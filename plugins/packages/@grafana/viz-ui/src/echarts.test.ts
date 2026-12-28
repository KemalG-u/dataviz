import { LineChart } from 'echarts/charts';
import * as core from 'echarts/core';
import { LabelLayout } from 'echarts/features';
import { type EChartsExtension, initializeECharts, registerEdgeLabels, registerHeatmapCellsShape } from './echarts';
import { defaultExtensions, defaultModules } from './echarts/defaults';
import * as reveal from './echarts/reveal';

function makeRuntime() {
	const calls: string[] = [];
	const runtime = {
		graphic: { ...core.graphic, registerShape: jest.fn() },
		helper: core.helper,
		registerUpdateLifecycle: jest.fn((stage: string) => {
			calls.push(stage);
		}),
		use: jest.fn(() => {
			calls.push('use');
		}),
	};
	return { runtime, calls };
}

describe('initializeECharts', () => {
	it('installs the panel hooks around LabelLayout on each independent runtime', () => {
		for (const { runtime, calls } of [makeRuntime(), makeRuntime()]) {
			initializeECharts(runtime, defaultModules, defaultExtensions);
			expect(runtime.use).toHaveBeenCalledWith(expect.arrayContaining([LabelLayout]));
			expect(calls).toEqual([
				'series:layoutlabels',
				'use',
				'series:layoutlabels',
				'series:afterupdate',
				'series:beforeupdate',
				'series:beforeupdate',
			]);
			expect(runtime.graphic.registerShape).toHaveBeenCalledTimes(1);
		}
	});

	it('accepts additional modules and skips matching hooks across separate bundles', () => {
		const { runtime, calls } = makeRuntime();
		const { register } = initializeECharts(runtime, [LabelLayout], [registerEdgeLabels, registerEdgeLabels]);
		jest.isolateModules(() => {
			const other = jest.requireActual<typeof import('./echarts')>('./echarts');
			expect(other.registerEdgeLabels).not.toBe(registerEdgeLabels);
			other.initializeECharts({ ...runtime }, [LineChart], [other.registerEdgeLabels]);
			register(other.registerEdgeLabels);
		});
		expect(runtime.use).toHaveBeenLastCalledWith([LineChart]);
		expect(calls).toEqual(['series:layoutlabels', 'use', 'series:layoutlabels', 'use']);
	});

	it('registers a lazy shape once without reinstalling native modules', () => {
		const { runtime } = makeRuntime();
		const { register } = initializeECharts(runtime, []);
		expect(runtime.graphic.registerShape).not.toHaveBeenCalled();
		register(registerHeatmapCellsShape);
		register({ ...registerHeatmapCellsShape });
		expect(runtime.graphic.registerShape).toHaveBeenCalledTimes(1);
		expect(runtime.use).toHaveBeenCalledTimes(1);
	});

	it('rejects late beforeUse hooks through both entry points', () => {
		const { runtime, calls } = makeRuntime();
		const { register } = initializeECharts(runtime, [LabelLayout]);
		expect(() => register(registerEdgeLabels)).toThrow('before the first use');
		expect(() => initializeECharts(runtime, [], [registerEdgeLabels])).toThrow('before the first use');
		expect(calls).toEqual(['use']);
	});

	it('checks revisions before running any hooks in a batch', () => {
		const { runtime, calls } = makeRuntime();
		const incompatible = { ...registerEdgeLabels, revision: 2 };
		expect(() => initializeECharts(runtime, [], [registerEdgeLabels, incompatible])).toThrow('Incompatible');
		expect(calls).toEqual([]);
		const { register } = initializeECharts(runtime, [LabelLayout], [registerEdgeLabels]);
		expect(() => register(incompatible)).toThrow('Incompatible');
	});

	it('rejects recursive installation and remembers failed extensions independently', () => {
		const { runtime } = makeRuntime();
		const { register } = initializeECharts(runtime, []);
		const recursive: EChartsExtension = { id: 'recursive', revision: 1, afterUse: () => register(recursive) };
		expect(() => register(recursive)).toThrow('initializing');
		expect(() => register(recursive)).toThrow('failed');
		register(registerHeatmapCellsShape);
		expect(runtime.graphic.registerShape).toHaveBeenCalledTimes(1);
	});

	it('stops before installing modules if an early hook fails', () => {
		const { runtime } = makeRuntime();
		const broken = {
			id: 'broken',
			revision: 1,
			beforeUse: () => {
				throw new Error('hook failure');
			},
		};
		expect(() => initializeECharts(runtime, [LabelLayout], [broken])).toThrow('hook failure');
		expect(runtime.use).not.toHaveBeenCalled();
		expect(() => initializeECharts(runtime, [])).toThrow('failed');
	});

	it('refuses another attempt after a partial native installation', () => {
		const { runtime } = makeRuntime();
		runtime.use.mockImplementation(() => {
			throw new Error('native failure');
		});
		expect(() => initializeECharts(runtime, [LabelLayout], [registerEdgeLabels])).toThrow('native failure');
		expect(() => initializeECharts(runtime, [])).toThrow('failed');
		expect(runtime.registerUpdateLifecycle).toHaveBeenCalledTimes(1);
	});

	it('rejects a previous initializer protocol before registration', () => {
		const { runtime } = makeRuntime();
		Object.defineProperty(runtime.use, Symbol.for('@grafana/echarts-initializer'), {
			value: { revision: 1, ready: true },
		});
		expect(() => initializeECharts(runtime, [])).toThrow('Incompatible');
		expect(runtime.use).not.toHaveBeenCalled();
	});

	it('reveals labels indexed by another module instance', () => {
		const chart = {};
		const label = { ignore: true, markRedraw: jest.fn(), getBoundingRect: jest.fn(), getComputedTransform: jest.fn() };
		reveal.setRevealIndex(chart, new Map([[reveal.markKey(0, 'node', 1), [label]]]));
		jest.isolateModules(() => {
			const other = jest.requireActual<typeof reveal>('./echarts/reveal');
			other.revealEdgeLabelsFor(chart, { seriesIndex: 0, dataType: 'node', dataIndex: 1 });
		});
		expect(label.ignore).toBe(false);
	});
});
