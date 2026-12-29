import type { Hint } from './schema.ts';
import type { GrafanaTheme2 } from '@grafana/data';
import type { Completion, CompletionContext } from '@codemirror/autocomplete';
import { Compartment } from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { linter } from '@codemirror/lint';
import { acceptCompletion, autocompletion, pickedCompletion, startCompletion } from '@codemirror/autocomplete';
import { oneDark } from '@codemirror/theme-one-dark';
import { format, getLocation, findNodeAtLocation, parseTree } from 'jsonc-parser';
import { config } from './examples.ts';

function sample(node: Hint, key: string | number | undefined, idx: number) {
  if (node.initial !== undefined) {
    return node.initial;
  }
  if (key === 'panel') {
    return config(idx).panel;
  }
  return (
    node.values?.[0] ??
    (node.items || node.type === 'array'
      ? []
      : node.props || node.type === 'object'
        ? {}
        : node.type === 'number'
          ? 0
          : '')
  );
}
// Format the touched lines in the same undo step as accepting the suggestion.
function insertFormatted(template: string): Exclude<Completion['apply'], string | undefined> {
  return (view, completion, from, to) => {
    const { state } = view;
    const sibling = /^\s*"/.test(state.doc.sliceString(to));
    const insert = template + (sibling ? ',' : '');
    const changes = state.changes({ from, to, insert });
    const doc = changes.apply(state.doc);
    const offset = doc.lineAt(from).from;
    const length = doc.lineAt(from + insert.length).to - offset;
    const edits = format(doc.toString(), { offset, length }, { insertSpaces: true, tabSize: 2 });
    const anchor = from + template.length - (/(?:\{\}|\[\]|"")$/.test(template) ? 1 : 0);
    view.dispatch(
      {
        changes,
        selection: { anchor },
        annotations: pickedCompletion.of(completion),
        userEvent: 'input.complete',
        scrollIntoView: true,
      },
      {
        sequential: true,
        changes: edits.map((edit) => ({ from: edit.offset, to: edit.offset + edit.length, insert: edit.content })),
      }
    );
  };
}

function complete(c: CompletionContext, idx: number) {
  const text = c.state.doc.toString(),
    pos = c.pos;
  const loc = getLocation(text, pos);
  const path = loc.path.slice();
  const key = loc.isAtPropertyKey ? path.pop() : null;
  const tree = parseTree(text);
  if (!tree) {
    return null;
  }
  const type = findNodeAtLocation(tree, ['panel', 'type'])?.value;
  let node: Hint | undefined = Object.hasOwn(SCHEMA, type) ? SCHEMA[type] : SCHEMA[config(idx).panel.type];
  for (const part of path) {
    node = typeof part === 'number' ? node?.items : node?.props?.[part];
  }
  if (!node) {
    return null;
  }
  const word = c.matchBefore(/["\w.\- ]*$/);
  const quote = word?.text.indexOf('"') ?? -1;
  const from = word && quote >= 0 ? word.from + quote : pos - (word?.text.trimStart().length || 0);
  const after = text.slice(pos);
  const tail = quote >= 0 ? after.match(/^[^"\n,:}\]]*"/)?.[0] || '' : after.match(/^[\w.-]*/)?.[0] || '';
  const to = pos + tail.length;
  const options: Completion[] = [];
  if (!c.explicit && word?.text.endsWith('"') && word.text.indexOf('"') !== word.text.length - 1) {
    return null;
  }
  const prefix = text.slice(from, pos).replace(/^"/, '').toLowerCase();
  const add = (label: unknown, template: string, detail: string, type: string, info?: string) => {
    if (!c.explicit && !String(label).toLowerCase().startsWith(prefix)) {
      return;
    }
    options.push({ label: String(label), apply: insertFormatted(template), detail, type, info });
  };
  if (loc.isAtPropertyKey) {
    const parent = findNodeAtLocation(tree, path);
    const keys = parent?.children?.map((n) => n.children?.[0]?.value) || [];
    for (const [k, v] of Object.entries(node.props || {})) {
      if (keys.includes(k) && k !== key) {
        continue;
      }
      const suffix = /^\s*:/.test(text.slice(to)) ? '' : ': ' + JSON.stringify(sample(v, k, idx));
      add(
        k,
        JSON.stringify(k) + suffix,
        v.values?.join(' | ') || v.type || (v.items ? 'array' : 'object'),
        'property',
        v.description
      );
    }
  } else {
    const name = path.at(-1);
    let vals = node.values;
    if (name === 'unit') {
      vals = ['ms', 's', 'reqps', 'percent', 'bytes', 'Bps', 'short', 'celsius', 'none'];
    }
    for (const val of vals || []) {
      add(val, JSON.stringify(val), String(name), 'constant');
    }
    if (!vals && (node.props || node.items)) {
      add(node.items ? 'Array' : 'Object', JSON.stringify(sample(node, name, idx)), 'Insert template', 'type');
    }
  }
  if (!options.length) {
    return null;
  }
  // Explicit completion keeps alternatives available, with prefix matches first for Tab.
  if (c.explicit && prefix) {
    const rank = (option: Completion) => (option.label.toLowerCase().startsWith(prefix) ? 0 : 1);
    options.sort((a, b) => rank(a) - rank(b));
  }
  return { from, to, options, filter: false };
}
export function createEditor(
  parent: HTMLElement,
  idx: number,
  doc: string,
  onChange: (doc: string) => void,
  onCursor: (cursor: string) => void
) {
  const editorTheme = new Compartment();
  const editor = new EditorView({
    parent,
    doc,
    extensions: [
      basicSetup,
      json(),
      editorTheme.of([]),
      linter(jsonParseLinter()),
      keymap.of([{ key: 'Tab', run: acceptCompletion }, indentWithTab, { key: 'Alt-/', run: startCompletion }]),
      autocompletion({
        override: [(context) => complete(context, idx)],
        interactionDelay: 0,
        activateOnTyping: true,
        activateOnTypingDelay: 60,
      }),
      EditorView.updateListener.of((u) => {
        const p = u.state.selection.main.head,
          line = u.state.doc.lineAt(p);
        if (u.selectionSet || u.docChanged) {
          onCursor('Ln ' + line.number + ' · Col ' + (p - line.from + 1));
        }
        if (u.docChanged) {
          onChange(u.state.doc.toString());
        }
      }),
    ],
  });
  function replace(doc: string) {
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: doc },
      selection: { anchor: 0 },
      scrollIntoView: true,
    });
  }
  return {
    replace,
    text: () => editor.state.doc.toString(),
    setTheme({ colors, typography }: GrafanaTheme2) {
      const surface = { backgroundColor: colors.background.primary, color: colors.text.primary };
      const styles = EditorView.theme({
        '&': { ...surface, height: '100%', fontSize: typography.bodySmall.fontSize },
        '.cm-gutters': { ...surface, color: colors.text.secondary },
        '.cm-scroller': { fontFamily: typography.fontFamilyMonospace, lineHeight: '1.65' },
      });
      editor.dispatch({ effects: editorTheme.reconfigure(colors.mode === 'dark' ? [styles, oneDark] : styles) });
    },
    destroy: () => editor.destroy(),
  };
}
