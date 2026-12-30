declare const LOCAL: boolean;
import { getThemeById } from '@grafana/data';
import {
	Box,
	Button,
	Combobox,
	Field,
	GlobalStyles,
	IconButton,
	Modal,
	Stack,
	Text,
	TextArea,
	TextLink,
	ThemeContext,
	Tooltip,
	useTheme2,
} from '@grafana/ui';
import icons from '@grafana/viz-renderer/icons.json';
import type { RenderHandle, RenderState } from '@grafana/viz-renderer/standalone';
import { render, version } from '@grafana/viz-renderer/standalone';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { cacheStore } from 'react-inlinesvg';
import type { Snapshot } from './data.ts';
import { canEditSnapshot, readData } from './data.ts';
import { createEditor } from './editor.ts';
import { cases, config, panelDescription, type Example as Scenario, snapshot } from './examples.ts';
import { Inspector, numericRows } from './Inspector.tsx';
import { readView, type View, viewUrl } from './links.ts';
import { SplitPane } from './SplitPane.tsx';
import { renderColor } from './timing.ts';

declare const CONTROL_ICONS: Record<string, string>;

// The editor and standalone renderer have separate Grafana UI icon caches.
for (const [key, content] of Object.entries({ ...icons, ...CONTROL_ICONS })) {
	cacheStore.set(`public/build/img/icons/${key}.svg`, { content, status: 'loaded' });
}

const allOptions = cases.map(({ group, label, description }, value) => ({ group, label, description, value }));
const options = allOptions.filter(({ value }) => LOCAL || !cases[value].dataSource);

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
	const editable = canEditSnapshot(data);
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
				description={`${editable ? 'Edit the snapshot or paste replacement data.' : 'This snapshot is too large to edit. Paste replacement data instead.'} Copy JSON from Grafana’s Inspect → JSON → DataFrame JSON (from Query). Anyone with the URL can read applied data and panel edits.`}
				invalid={!!error}
				error={error}
			>
				<TextArea
					ref={input}
					id="data"
					defaultValue={editable ? pretty(data) : ''}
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

const warmedVisualizations = new Set<string>();

function PanelInfo({
	description,
	scenario,
	replaced,
}: {
	description: unknown;
	scenario: Scenario;
	replaced: boolean;
}) {
	if (typeof description !== 'string' || !description.trim()) return null;
	if (replaced && description === panelDescription(scenario)) return null;
	const context = replaced ? undefined : scenario.context;
	return (
		<Tooltip
			interactive
			content={
				<Stack direction="column" gap={1}>
					<div style={{ whiteSpace: 'pre-wrap' }}>{description}</div>
					{context && (
						<div>
							{context.simulated ? 'Background' : 'Source'} ·{' '}
							<TextLink external inline variant="bodySmall" href={context.href}>
								{context.source}
							</TextLink>
						</div>
					)}
				</Stack>
			}
		>
			<IconButton name="info-circle" size="md" aria-label="Panel description" />
		</Tooltip>
	);
}

function Preview({
	doc,
	data,
	loading,
	error,
	scenario,
	replaced,
}: {
	doc: string;
	data?: Snapshot;
	loading: boolean;
	error: string;
	scenario: Scenario;
	replaced: boolean;
}) {
	const chart = useRef<HTMLDivElement>(null);
	const handle = useRef<RenderHandle>(null);
	const {
		colors: { mode },
	} = useTheme2();
	const [state, setState] = useState<RenderState>();
	const [timing, setTiming] = useState<{ ms: number; warmupMs?: number }>();
	const renderMs = timing?.ms;
	const [problem, setProblem] = useState('');
	const [description, setDescription] = useState<unknown>();
	useLayoutEffect(() => () => handle.current?.destroy(), []);
	useEffect(() => {
		const element = chart.current;
		if (!(element && data) || loading) return;
		let observer: MutationObserver | undefined;
		try {
			const draft = JSON.parse(doc);
			if (draft?.specVersion !== 1 || !draft.panel?.type || 'data' in draft) {
				throw new Error('Use specVersion 1 and panel.type. Edit query results in Edit or paste data.');
			}
			const spec = { ...draft, data, theme: mode };
			setDescription(draft.panel.description);
			// onState skips consecutive ready states. The renderer writes data-viz-state on every draw.
			const { seriesType, pieType, heatmapLayout, streamChartType } = draft.panel.options ?? {};
			const key = JSON.stringify([draft.panel.type, seriesType, pieType, heatmapLayout, streamChartType]);
			let warmupMs: number | undefined;
			setTiming(undefined);
			let start: number;
			observer = new MutationObserver(() => {
				const status = element.dataset.vizState;
				if (status === 'rendering') return;
				// First use can include lazy initialization. Time a fresh update after the first successful draw.
				if (status === 'ready' && !warmedVisualizations.has(key) && handle.current) {
					warmupMs = performance.now() - start;
					warmedVisualizations.add(key);
					start = performance.now();
					handle.current.update(spec);
					return;
				}
				observer?.disconnect();
				if (status === 'ready') setTiming({ ms: performance.now() - start, warmupMs });
			});
			observer.observe(element, { attributes: true, attributeFilter: ['data-viz-state'] });
			start = performance.now();
			if (handle.current) handle.current.update(spec);
			else handle.current = render(element, spec, { onState: setState });
			setProblem('');
		} catch (e) {
			observer?.disconnect();
			setProblem(e instanceof Error ? e.message : String(e));
		}
		return () => observer?.disconnect();
	}, [doc, data, mode, loading]);
	const message = problem || state?.error?.message || error;
	const warmup = timing?.warmupMs === undefined ? '' : ` (${timing.warmupMs.toFixed(1)} ms warm-up)`;
	const ready = timing ? `Rendered in ${timing.ms.toFixed(1)} ms${warmup}` : 'Rendering…';
	const labels = { ready, 'no-data': 'No data', error: 'Error' };
	let label = state ? labels[state.state] : 'Rendering…';
	if (problem) label = state ? 'Last valid preview' : 'Cannot render';
	if (error) label = 'Cannot render';
	if (loading) label = 'Loading…';
	const color = !loading && state?.state === 'ready' && renderMs !== undefined ? renderColor(renderMs) : 'secondary';
	return (
		<Panel>
			<Bar title="Preview" info={<PanelInfo description={description} scenario={scenario} replaced={replaced} />}>
				<Text role="status" color={message ? 'error' : color} variant="bodySmall">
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

function Panel({ children }: { children: ReactNode }) {
	return (
		<Box
			element="section"
			display="flex"
			direction="column"
			minWidth={0}
			flex={1}
			minHeight={0}
			backgroundColor="primary"
			borderStyle="solid"
			borderColor="weak"
			borderRadius="default"
		>
			{children}
		</Box>
	);
}

function Bar({ title, info, children }: { title: string; info?: ReactNode; children: ReactNode }) {
	return (
		<Box padding={1}>
			<Stack alignItems="center" wrap="wrap" justifyContent="space-between">
				<Stack alignItems="center" gap={0.5}>
					<Text weight="medium">{title}</Text>
					{info}
				</Stack>
				{children}
			</Stack>
		</Box>
	);
}

function Configuration({ idx, drafts, onChange }: { idx: number; drafts: Drafts; onChange: (doc: string) => void }) {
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
		return () => {
			clearTimeout(timer);
			view.destroy();
		};
	}, [idx, drafts, onChange]);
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
		<Panel>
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

async function loadExample({ idx, data, to }: View, signal: AbortSignal): Promise<Snapshot> {
	if (data) return data;
	if (LOCAL && cases[idx].dataSource === 'testdata') {
		const res = await fetch('/live', { signal });
		if (!res.ok) throw new Error(`${await res.text()}. Check local Grafana or choose a local fixture.`);
		return res.json();
	}
	return snapshot(idx, to);
}

function Example({ view, select, drafts }: { view: View; select: (idx: number) => void; drafts: Drafts }) {
	const { idx } = view;
	const {
		colors: { mode },
	} = useTheme2();
	const [linkError, setLinkError] = useState('');

	const [doc, setDoc] = useState(() => drafts.get(idx) ?? pretty(config(idx)));
	const [editing, setEditing] = useState(false);

	const isTestData = LOCAL && cases[idx].dataSource === 'testdata';
	const [refresh, setRefresh] = useState(0);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');
	const [current, setSnapshot] = useState<{ data: Snapshot; rows: ReturnType<typeof numericRows>; source: string }>();
	const data = current?.data;
	const hasTime =
		data &&
		Object.values(data.results).some((result) =>
			result.frames?.some((frame) => frame.schema.fields.some((field) => field.type === 'time'))
		);
	const apply = useCallback((data: Snapshot, source: string) => {
		setSnapshot({ data, source, rows: numericRows(data) });
		setError('');
	}, []);
	useEffect(() => {
		if (loading) return;
		let active = true;
		const state = {
			idx,
			doc,
			to: hasTime ? data?.range.to : undefined,
			data: current?.source === 'Local fixture' ? undefined : data,
		};
		viewUrl(new URL(location.href), state, mode)
			.then((url) => {
				if (!active) return;
				history.replaceState(null, '', url);
				setLinkError('');
			})
			.catch(() => {
				if (!active) return;
				history.replaceState(null, '', location.pathname);
				setLinkError('This view could not be saved in the URL. Try a smaller snapshot.');
			});
		return () => {
			active = false;
		};
	}, [idx, doc, current, data, hasTime, mode, loading]);
	useEffect(() => {
		const controller = new AbortController();
		const { signal } = controller;
		setLoading(true);
		setError('');
		const input = refresh ? { idx } : view;
		loadExample(input, signal)
			.then((next) => {
				if (!signal.aborted)
					apply(next, input.data ? 'Shared snapshot' : isTestData ? 'Grafana TestData · Random walk' : 'Local fixture');
			})
			.catch((e) => {
				if (!signal.aborted) setError(e instanceof Error ? e.message : String(e));
			})
			.finally(() => {
				if (!signal.aborted) setLoading(false);
			});
		return () => controller.abort();
	}, [idx, isTestData, refresh, view, apply]);
	return (
		<>
			<nav>
				<Stack alignItems="center" wrap="wrap">
					<label htmlFor="case">Scenario</label>
					<Box width="320px" maxWidth="100%">
						<Combobox
							id="case"
							options={options}
							value={allOptions[idx]}
							onChange={(option) => {
								if (option.value !== idx) select(option.value);
							}}
						/>
					</Box>
					<Button variant="secondary" onClick={() => select(idx)}>
						Reset example
					</Button>
					{isTestData && (
						<Button disabled={loading} onClick={() => setRefresh((n) => n + 1)}>
							Refresh data
						</Button>
					)}
				</Stack>
			</nav>
			{linkError && (
				<Text role="alert" color="warning">
					{linkError}
				</Text>
			)}
			<Box element="main" display="flex" flex={{ xs: '0 0 auto', lg: '1 0 0' }} minHeight={{ xs: 0, lg: '446px' }}>
				<SplitPane direction="row" label="Resize editor" fraction={0.41} minimum={320} secondaryMinimum={360}>
					<Configuration idx={idx} drafts={drafts} onChange={setDoc} />
					<SplitPane direction="column" label="Resize preview" fraction={0.69} minimum={260} secondaryMinimum={170}>
						<Preview
							scenario={cases[idx]}
							replaced={!!current && !isTestData && current.source !== 'Local fixture'}
							doc={doc}
							data={data}
							loading={loading}
							error={data ? '' : error}
						/>
						<Panel>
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
							{error && data && (
								<Box paddingX={1}>
									<Text role="alert" color="warning">
										Using previous data. {error}
									</Text>
								</Box>
							)}
							{current && (
								<>
									<Box paddingX={1}>
										<Text variant="bodySmall" color="secondary">
											{current.rows.length} numeric fields · {current.source}
											{hasTime && ` / ${time(current.data.range.from)} – ${time(current.data.range.to)}`}
										</Text>
									</Box>
									<Inspector rows={current.rows} />
								</>
							)}
						</Panel>
					</SplitPane>
				</SplitPane>
			</Box>
			{editing && data && <SnapshotModal data={data} onApply={apply} onDismiss={() => setEditing(false)} />}
		</>
	);
}

function Playground({ initial }: { initial: View }) {
	const [mode, setMode] = useState(new URL(location.href).searchParams.get('theme') === 'light' ? 'light' : 'dark');
	const nextMode = mode === 'dark' ? 'light' : 'dark';
	const [view, setView] = useState(initial);
	const [resetCount, setResetCount] = useState(0);
	const [drafts] = useState(
		() => new Map<number, string>(initial.doc === undefined ? [] : [[initial.idx, initial.doc]])
	);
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
				<Example
					key={`${view.idx}-${resetCount}`}
					view={view}
					select={(idx) => {
						if (idx === view.idx) {
							drafts.delete(idx);
							// Drop pasted data immediately, even if reloading TestData fails.
							history.replaceState(null, '', location.pathname + location.search);
							setResetCount((n) => n + 1);
						}
						setView({ idx });
					}}
					drafts={drafts}
				/>
			</Box>
		</ThemeContext.Provider>
	);
}

// Load before the first canvas measurement.
await Promise.allSettled([400, 500, 600].map((weight) => document.fonts.load(`${weight} 14px Inter`)));
const root = createRoot(document.getElementById('root')!);
let navigation = 0;
async function openView() {
	const id = ++navigation;
	try {
		const initial = await readView(new URL(location.href));
		if (!LOCAL && cases[initial.idx].dataSource && !initial.data)
			throw new Error('Live TestData requires the local playground.');
		if (id !== navigation) return;
		root.render(<Playground key={id} initial={initial} />);
	} catch {
		if (id !== navigation) return;
		root.render(
			<p role="alert">
				Could not open this playground link. <a href={location.pathname}>Open the default scenario</a>
			</p>
		);
	}
}
await openView();
window.addEventListener('hashchange', openView);
window.addEventListener('pagehide', (e) => {
	if (!e.persisted) root.unmount();
});
