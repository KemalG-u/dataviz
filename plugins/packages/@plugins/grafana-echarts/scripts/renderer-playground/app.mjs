import { Compartment } from '@codemirror/state';
import { basicSetup } from 'codemirror';
import { EditorView, keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import { linter } from '@codemirror/lint';
import { acceptCompletion, autocompletion, pickedCompletion, startCompletion } from '@codemirror/autocomplete';
import { oneDark } from '@codemirror/theme-one-dark';
import { format, getLocation, findNodeAtLocation, parseTree } from 'jsonc-parser';
import { render, version } from '@grafana/viz-renderer/standalone';

import { cases, live, config, snapshot } from './examples.mjs';

const $ = (id) => document.getElementById(id);
const pretty = (x) => JSON.stringify(x, null, 2);
let idx = 0,
  handle,
  lastState,
  invalidDraft = false,
  context,
  timer,
  generation = 0,
  theme = 'dark',
  loading = false;
const drafts = new Map();
function sample(node, key) {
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
function insertFormatted(template) {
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

function complete(c) {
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
  const series = findNodeAtLocation(tree, ['panel', 'options', 'seriesType'])?.value;
  const family = Object.hasOwn(SCHEMA, type) ? SCHEMA[type] : SCHEMA[config(idx).panel.type];
  let node = family[series] ?? Object.values(family)[0];
  for (const part of path) {
    node = typeof part === 'number' ? node?.items : node?.props?.[part];
  }
  if (!node) {
    return null;
  }
  const word = c.matchBefore(/["\w.\- ]*$/);
  const quote = word?.text.indexOf('"') ?? -1;
  const from = quote >= 0 ? word.from + quote : pos - (word?.text.trimStart().length || 0);
  const after = text.slice(pos);
  const tail = quote >= 0 ? after.match(/^[^"\n,:}\]]*"/)?.[0] || '' : after.match(/^[\w.-]*/)?.[0] || '';
  const to = pos + tail.length;
  const options = [];
  if (!c.explicit && word?.text.endsWith('"') && word.text.indexOf('"') !== word.text.length - 1) {
    return null;
  }
  const prefix = text.slice(from, pos).replace(/^"/, '').toLowerCase();
  const add = (label, template, detail, type, info) => {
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
      const suffix = /^\s*:/.test(text.slice(to)) ? '' : ': ' + JSON.stringify(sample(v, k));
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
      add(node.items ? 'Array' : 'Object', JSON.stringify(sample(node, name)), 'Insert template', 'type');
    }
  }
  if (!options.length) {
    return null;
  }
  // Explicit completion keeps alternatives available, with prefix matches first for Tab.
  if (c.explicit && prefix) {
    const rank = (option) => (option.label.toLowerCase().startsWith(prefix) ? 0 : 1);
    options.sort((a, b) => rank(a) - rank(b));
  }
  return { from, to, options, filter: false };
}
function message(status, error = '') {
  $('status').textContent = status;
  $('status').classList.toggle('bad', !!error);
  $('problem').hidden = !error;
  $('problem').textContent = error;
}
function fail(e) {
  message(handle ? 'Last valid preview' : 'Cannot render', e.message);
}
// The renderer only reports state transitions. A refresh can keep the same state.
function showState(state) {
  lastState = state;
  if (!invalidDraft && !loading) {
    message(
      state.state === 'ready' ? '● Ready' : state.state === 'no-data' ? 'No data' : 'Error',
      state.error?.message
    );
  }
}

function draw() {
  if (loading || !context) {
    return;
  }
  clearTimeout(timer);
  try {
    const draft = JSON.parse(editor.state.doc.toString());
    if (draft?.specVersion !== 1 || !draft.panel?.type || 'data' in draft) {
      throw Error('Use specVersion 1 and panel.type. Edit query results in Edit data.');
    }
    const spec = { ...draft, data: context, theme };
    invalidDraft = false;
    if (handle) {
      if (lastState) {
        showState(lastState);
      }
      handle.update(spec);
    } else {
      message('Rendering…');
      handle = render($('chart'), spec, { onState: showState });
    }
  } catch (e) {
    invalidDraft = true;
    fail(e);
  }
}
const editorTheme = new Compartment();
const editor = new EditorView({
  parent: $('editor'),
  doc: pretty(config(0)),
  extensions: [
    basicSetup,
    json(),
    editorTheme.of(oneDark),
    linter(jsonParseLinter()),
    keymap.of([{ key: 'Tab', run: acceptCompletion }, indentWithTab, { key: 'Alt-/', run: startCompletion }]),
    autocompletion({ override: [complete], interactionDelay: 0, activateOnTyping: true, activateOnTypingDelay: 60 }),
    EditorView.updateListener.of((u) => {
      const p = u.state.selection.main.head,
        line = u.state.doc.lineAt(p);
      $('cursor').textContent = 'Ln ' + line.number + ' · Col ' + (p - line.from + 1);
      if (u.docChanged) {
        drafts.set(idx, u.state.doc.toString());
        clearTimeout(timer);
        timer = setTimeout(draw, 180);
      }
    }),
  ],
});
function replace(doc) {
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: doc },
    selection: { anchor: 0 },
    scrollIntoView: true,
  });
}
function inspect(data) {
  const rows = [];
  for (const [refId, result] of Object.entries(data.results)) {
    for (const frame of result.frames ?? []) {
      frame.schema.fields.forEach((field, index) => {
        if (field.type === 'number') {
          const values = frame.data.values[index];
          const latest = values.at(-1);
          rows.push([
            refId,
            field.name,
            values.filter((v) => v != null).length,
            typeof latest === 'number' ? latest.toFixed(2) : '—',
          ]);
        }
      });
    }
  }
  $('summary').textContent = rows.length + ' numeric fields';
  const time = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  $('info').textContent =
    (idx === live ? 'Grafana TestData · Random walk' : 'Local fixture') +
    '   /   ' +
    time(data.range.from) +
    ' – ' +
    time(data.range.to);
  const table = document.createElement('table');
  for (const [i, row] of [['Query', 'Field', 'Samples', 'Latest'], ...rows].entries()) {
    const tr = table.insertRow();
    for (const v of row) {
      const cell = document.createElement(i ? 'td' : 'th');
      cell.textContent = v;
      tr.append(cell);
    }
  }
  $('table').replaceChildren(table);
}
async function load(change = false) {
  const id = ++generation;
  loading = true;
  clearTimeout(timer);
  $('refresh').disabled = true;
  $('raw').disabled = true;
  if (change) {
    handle?.destroy();
    handle = null;
    lastState = null;
    context = null;
    $('info').textContent = '';
    $('table').replaceChildren();
    $('summary').textContent = '';
    replace(drafts.get(idx) ?? pretty(config(idx)));
  }
  message('Loading…');
  try {
    let next;
    if (idx === live) {
      const res = await fetch('/live');
      if (!res.ok) {
        throw Error((await res.text()) + '. Check local Grafana or choose a local fixture.');
      }
      next = await res.json();
    } else {
      next = snapshot(idx);
    }
    if (id !== generation) {
      return;
    }
    inspect(next);
    context = next;
    loading = false;
    draw();
  } catch (e) {
    if (id === generation) {
      fail(e);
    }
  } finally {
    if (id === generation) {
      loading = false;
      $('refresh').disabled = false;
      $('raw').disabled = !context;
    }
  }
}
$('version').textContent = 'Renderer ' + version;
cases.forEach(([name], i) => $('case').add(new Option(name, String(i))));
$('case').onchange = () => {
  idx = Number($('case').value);
  load(true);
};
$('reset').onclick = () => replace(pretty(config(idx)));
$('refresh').onclick = () => load();
$('theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  $('theme').setAttribute('aria-pressed', String(theme === 'light'));
  $('theme').title = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
  document.documentElement.style.colorScheme = theme;
  editor.dispatch({ effects: editorTheme.reconfigure(theme === 'dark' ? oneDark : []) });
  if (handle && context) {
    draw();
  }
};
$('format').onclick = () => {
  try {
    replace(pretty(JSON.parse(editor.state.doc.toString())));
  } catch (e) {
    fail(e);
  }
};
$('copy').onclick = async () => {
  await navigator.clipboard.writeText(editor.state.doc.toString());
  $('copy').textContent = 'Copied';
  setTimeout(() => ($('copy').textContent = 'Copy'), 1100);
};
$('raw').onclick = () => {
  $('data').value = pretty(context);
  $('dataError').textContent = '';
  document.querySelector('dialog').showModal();
};
$('apply').onclick = () => {
  try {
    const next = JSON.parse($('data').value);
    if (
      !Number.isFinite(next?.range?.from) ||
      !Number.isFinite(next.range.to) ||
      !Number.isFinite(next.capturedAt) ||
      !next.results ||
      typeof next.results !== 'object' ||
      Array.isArray(next.results)
    ) {
      throw Error('Supply range.from, range.to, capturedAt and results.');
    }
    inspect(next);
    context = next;
    document.querySelector('dialog').close();
    draw();
  } catch (error) {
    $('dataError').textContent = error.message;
  }
};
$('close').onclick = () => document.querySelector('dialog').close();
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) {
    handle?.destroy();
  }
});
// Load before the first canvas measurement.
await Promise.allSettled([400, 500, 600].map((weight) => document.fonts.load(weight + ' 14px Inter')));
load();
