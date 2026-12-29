import type { ComponentProps, ReactNode, RefObject } from 'react';
import type { RenderHandle, RenderState } from '@grafana/viz-renderer/standalone';
import type { Snapshot } from './data.ts';
import { getThemeById } from '@grafana/data';
import {
  Box,
  Button,
  Combobox,
  Field,
  GlobalStyles,
  Modal,
  Stack,
  Text,
  TextArea,
  ThemeContext,
  useTheme2,
} from '@grafana/ui';
import { render, version } from '@grafana/viz-renderer/standalone';
import icons from '@grafana/viz-renderer/icons.json';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { cacheStore } from 'react-inlinesvg';

import { Inspector, numericRows } from './Inspector.tsx';
import { readData } from './data.ts';
import { createEditor } from './editor.ts';
import { cases, config, snapshot } from './examples.ts';

// The editor and standalone renderer have separate Grafana UI icon caches.
for (const [key, content] of Object.entries({ ...icons, ...CONTROL_ICONS })) {
  cacheStore.set(`public/build/img/icons/${key}.svg`, { content, status: 'loaded' });
}

const options = cases.map(({ group, label, description }, value) => ({ group, label, description, value }));

// Combobox's built-in filter only searches labels.
async function findExamples(query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/);
  return options.filter(({ group, label, description, value }) => {
    if (!LOCAL && cases[value].dataSource) return false;
    const text = [group, label, description].join(' ').toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

type Drafts = Map<number, string>;
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const time = (t: number) =>
  new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function SnapshotModal({
  data,
  onApply,
  onDismiss,
}: {
  data: Snapshot;
  onApply: (data: Snapshot, source: string) => void;
  onDismiss: () => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [error, setError] = useState('');
  function apply() {
    try {
      const value = JSON.parse(input.current!.value);
      const next = readData(value, data.range);
      onApply(next, next === value ? 'Edited snapshot' : 'Imported frames');
      onDismiss();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <Modal title="Query snapshot" isOpen onDismiss={onDismiss} initialFocus={-1}>
      <Field
        label="Data JSON"
        description="Edit the snapshot or replace it with JSON from Grafana’s Inspect → JSON → DataFrame JSON (from Query)."
        invalid={!!error}
        error={error}
      >
        <TextArea
          ref={input}
          id="data"
          defaultValue={pretty(data)}
          spellCheck={false}
          rows={16}
          autoFocus
          onFocus={(e) => e.target.select()}
          style={{ fontFamily: 'monospace', maxHeight: '45vh' }}
        />
      </Field>
      <Modal.ButtonRow>
        <Button variant="secondary" onClick={onDismiss}>
          Cancel
        </Button>
        <Button id="apply" onClick={apply}>
          Apply data
        </Button>
      </Modal.ButtonRow>
    </Modal>
  );
}

function Preview({ doc, data, loading, error }: { doc: string; data?: Snapshot; loading: boolean; error: string }) {
  const chart = useRef<HTMLDivElement>(null);
  const handle = useRef<RenderHandle>(null);
  const {
    colors: { mode },
  } = useTheme2();
  const [state, setState] = useState<RenderState>();
  const [renderMs, setRenderMs] = useState<number>();
  const [problem, setProblem] = useState('');
  useLayoutEffect(() => () => handle.current?.destroy(), []);
  useEffect(() => {
    const element = chart.current;
    if (!element || !data || loading) return;
    let observer: MutationObserver | undefined;
    try {
      const draft = JSON.parse(doc);
      if (draft?.specVersion !== 1 || !draft.panel?.type || 'data' in draft) {
        throw Error('Use specVersion 1 and panel.type. Edit query results in Edit or paste data.');
      }
      const spec = { ...draft, data, theme: mode };
      // onState skips consecutive ready states. The renderer writes data-viz-state on every draw.
      setRenderMs(undefined);
      observer = new MutationObserver(() => {
        const status = element.dataset.vizState;
        if (status === 'rendering') return;
        observer?.disconnect();
        if (status === 'ready') setRenderMs(performance.now() - start);
      });
      observer.observe(element, { attributes: true, attributeFilter: ['data-viz-state'] });
      const start = performance.now();
      if (handle.current) handle.current.update(spec);
      else handle.current = render(element, spec, { onState: setState });
      setProblem('');
    } catch (e) {
      observer?.disconnect();
      setProblem(e instanceof Error ? e.message : String(e));
    }
    return () => observer?.disconnect();
  }, [doc, data, mode, loading]);
  const failure = error || problem;
  const message = failure || state?.error?.message;
  const ready = renderMs === undefined ? 'Rendering…' : `Rendered in ${renderMs.toFixed(1)} ms`;
  const labels = { ready, 'no-data': 'No data', error: 'Error' };
  let label = state ? labels[state.state] : 'Rendering…';
  if (failure) label = state ? 'Last valid preview' : 'Cannot render';
  if (loading) label = 'Loading…';
  return (
    <Panel flex={69} minHeight="260px">
      <Bar title="Preview">
        <Text role="status" color={message ? 'error' : 'success'} variant="bodySmall">
          {label}
        </Text>
      </Bar>
      {message && (
        <Box padding={1} role="alert">
          <Text color="error">{message}</Text>
        </Box>
      )}
      <div className="panel-body" ref={chart} />
    </Panel>
  );
}

function Panel({
  children,
  ...layout
}: Pick<ComponentProps<typeof Box>, 'children' | 'flex' | 'minHeight' | 'height'>) {
  return (
    <Box
      element="section"
      display="flex"
      direction="column"
      minWidth={0}
      {...layout}
      backgroundColor="primary"
      borderStyle="solid"
      borderColor="weak"
      borderRadius="default"
    >
      {children}
    </Box>
  );
}

function Bar({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box padding={1}>
      <Stack alignItems="center" wrap="wrap" justifyContent="space-between">
        <Text weight="medium">{title}</Text>
        {children}
      </Stack>
    </Box>
  );
}

function Configuration({
  idx,
  drafts,
  onChange,
  resetRef,
}: {
  idx: number;
  drafts: Drafts;
  onChange: (doc: string) => void;
  resetRef: RefObject<() => void>;
}) {
  const container = useRef<HTMLDivElement>(null);
  const editor = useRef<ReturnType<typeof createEditor>>(null);
  const theme = useTheme2();
  const [cursor, setCursor] = useState('Ln 1 · Col 1');
  const [feedback, setFeedback] = useState('');
  useLayoutEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const view = createEditor(
      container.current!,
      idx,
      drafts.get(idx) ?? pretty(config(idx)),
      (text) => {
        drafts.set(idx, text);
        clearTimeout(timer);
        timer = setTimeout(() => onChange(text), 180);
      },
      setCursor
    );
    editor.current = view;
    resetRef.current = () => view.replace(pretty(config(idx)));
    return () => {
      clearTimeout(timer);
      view.destroy();
    };
  }, [idx, drafts, onChange, resetRef]);
  useLayoutEffect(() => editor.current!.setTheme(theme), [theme]);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(''), 1500);
    return () => clearTimeout(timer);
  }, [feedback]);
  function format() {
    try {
      editor.current!.replace(pretty(JSON.parse(editor.current!.text())));
    } catch {
      setFeedback('Invalid JSON');
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(editor.current!.text());
      setFeedback('Copied');
    } catch {
      setFeedback('Copy failed');
    }
  }
  return (
    <Panel flex={{ xs: '0 0 auto', lg: 41 }} height={{ xs: '58vh', lg: 'auto' }} minHeight={0}>
      <Bar title="Panel configuration">
        <Stack>
          <Button size="sm" variant="secondary" onClick={format}>
            Format
          </Button>
          <Button size="sm" variant="secondary" onClick={copy}>
            Copy
          </Button>
        </Stack>
      </Bar>
      <div className="panel-body" ref={container} />
      <Box paddingX={1} paddingY={0.5}>
        <Stack alignItems="center" justifyContent="space-between" wrap="wrap" rowGap={0.5}>
          <Stack gap={1.5}>
            <Text variant="bodySmall" color="secondary">
              <kbd>Ctrl+Space</kbd> Suggest
            </Text>
            <Text variant="bodySmall" color="secondary">
              <kbd>Tab</kbd> Accept
            </Text>
          </Stack>
          <Text variant="bodySmall" color="secondary">
            {feedback || cursor}
          </Text>
        </Stack>
      </Box>
    </Panel>
  );
}

async function loadExample(idx: number, signal: AbortSignal): Promise<Snapshot> {
  if (LOCAL && cases[idx].dataSource === 'testdata') {
    const res = await fetch('/live', { signal });
    if (!res.ok) throw Error((await res.text()) + '. Check local Grafana or choose a local fixture.');
    return res.json();
  }
  return snapshot(idx);
}

function Example({ idx, select, drafts }: { idx: number; select: (idx: number) => void; drafts: Drafts }) {
  const reset = useRef<() => void>(() => {});
  const [doc, setDoc] = useState(() => drafts.get(idx) ?? pretty(config(idx)));
  const [editing, setEditing] = useState(false);
  const isTestData = LOCAL && cases[idx].dataSource === 'testdata';
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [current, setSnapshot] = useState<{ data: Snapshot; rows: ReturnType<typeof numericRows>; source: string }>();
  const data = current?.data;
  function apply(data: Snapshot, source: string) {
    setSnapshot({ data, source, rows: numericRows(data) });
    setError('');
  }
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError('');
    loadExample(idx, signal)
      .then((next) => {
        if (!signal.aborted) apply(next, isTestData ? 'Grafana TestData · Random walk' : 'Local fixture');
      })
      .catch((e) => {
        if (!signal.aborted) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [idx, isTestData, refresh]);
  return (
    <>
      <nav>
        <Stack alignItems="center" wrap="wrap">
          <label htmlFor="case">Scenario</label>
          <Box width="320px" maxWidth="100%">
            <Combobox
              id="case"
              options={findExamples}
              value={options[idx]}
              onChange={(option) => select(option.value)}
            />
          </Box>
          <Button variant="secondary" onClick={() => reset.current()}>
            Reset example
          </Button>
          {isTestData && (
            <Button disabled={loading} onClick={() => setRefresh((n) => n + 1)}>
              Refresh data
            </Button>
          )}
        </Stack>
      </nav>
      <Stack
        role="main"
        direction={{ xs: 'column', lg: 'row' }}
        gap={2}
        flex={{ xs: '0 0 auto', lg: '1 0 0' }}
        minHeight={{ xs: 0, lg: '446px' }}
      >
        <Configuration idx={idx} drafts={drafts} onChange={setDoc} resetRef={reset} />
        <Box
          element="aside"
          display="flex"
          direction="column"
          gap={2}
          minWidth={0}
          flex={{ xs: '0 0 auto', lg: 59 }}
          height={{ xs: '710px', lg: 'auto' }}
        >
          <Preview doc={doc} data={data} loading={loading} error={error} />
          <Panel flex={31} minHeight="170px">
            <Bar title="Data frames">
              <Button
                id="raw"
                size="sm"
                variant="secondary"
                disabled={loading || !data}
                onClick={() => setEditing(true)}
              >
                Edit or paste data
              </Button>
            </Bar>
            {current && (
              <>
                <Box paddingX={1}>
                  <Text variant="bodySmall" color="secondary">
                    {current.rows.length} numeric fields · {current.source} / {time(current.data.range.from)} –{' '}
                    {time(current.data.range.to)}
                  </Text>
                </Box>
                <Inspector rows={current.rows} />
              </>
            )}
          </Panel>
        </Box>
      </Stack>
      {editing && data && <SnapshotModal data={data} onApply={apply} onDismiss={() => setEditing(false)} />}
    </>
  );
}

function Playground() {
  const [mode, setMode] = useState('dark');
  const nextMode = mode === 'dark' ? 'light' : 'dark';
  const [idx, select] = useState(0);
  const [drafts] = useState(() => new Map<number, string>());
  const theme = useMemo(() => {
    const base = getThemeById(`visual_refresh_${mode}`);
    return { ...base, flags: { ...base.flags, visualDesignRefresh: true } };
  }, [mode]);
  return (
    <ThemeContext.Provider value={theme}>
      <GlobalStyles />
      <Box display="flex" direction="column" gap={2} padding={{ xs: 1, lg: 2 }} minHeight="100dvh">
        <header>
          <Stack justifyContent="space-between" alignItems="center" wrap="wrap">
            <Stack alignItems="center">
              <img src="./logo.svg" width="34" height="34" alt="" />
              <Text element="h1" variant="h4">
                Grafana VizKit playground
              </Text>
              <Text color="secondary" variant="bodySmall">
                v1 · Renderer {version}
              </Text>
            </Stack>
            <Button
              variant="secondary"
              tooltip={`Switch to ${nextMode} theme`}
              onClick={() => setMode(nextMode)}
              icon={
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {nextMode === 'light' ? (
                    <>
                      <circle cx="12" cy="12" r="4" />
                      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5" />
                    </>
                  ) : (
                    <path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z" />
                  )}
                </svg>
              }
            />
          </Stack>
        </header>
        <Example key={idx} idx={idx} select={select} drafts={drafts} />
      </Box>
    </ThemeContext.Provider>
  );
}

// Load before the first canvas measurement.
await Promise.allSettled([400, 500, 600].map((weight) => document.fonts.load(weight + ' 14px Inter')));
const root = createRoot(document.getElementById('root')!);
root.render(<Playground />);
window.addEventListener('pagehide', (e) => {
  if (!e.persisted) root.unmount();
});
