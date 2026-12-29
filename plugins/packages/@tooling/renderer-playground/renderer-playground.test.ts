import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import schema from '@grafana/viz-contract/schemas/viz-spec.schema.json' with { type: 'json' };
import { readData } from './src/data.ts';
import { cases, config, snapshot } from './src/examples.ts';
import { root } from './src/schema.ts';
import { workloads } from './src/performance.ts';

test('only Grafana TestData has a live data source', () => {
  assert.deepEqual(
    cases.filter((item) => item.dataSource).map((item) => item.label),
    ['Grafana TestData']
  );
});

test('every offline playground example produces a v1 renderer input', () => {
  const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema);
  for (const [i, scenario] of cases.entries()) {
    if (scenario.dataSource) continue;
    const draft = config(i);
    assert.deepEqual(Object.keys(draft).sort(), ['panel', 'specVersion']);
    const data = snapshot(i);
    assert.ok(validate({ ...draft, data, theme: 'dark' }), cases[i].label + JSON.stringify(validate.errors));
    for (const frame of data.results.A.frames) {
      const { values } = frame.data;
      assert.equal(values.length, frame.schema.fields.length);
      assert.ok(
        values.every((column) => column.length === values[0].length),
        cases[i].label
      );
    }
  }
});

test('editor hints include panel options and shared field definitions', () => {
  const panel = root['grafana-echartscartesian-panel'].props!.panel.props!;
  assert.ok(panel.options.props!.seriesType.values!.includes('Auto'));
  const defaults = panel.fieldConfig.props!.defaults.props!;
  assert.ok(defaults.custom.props!.axisPlacement.values!.includes('left'));
  assert.ok(defaults.thresholds.props!.steps.items!.props!.value);
  assert.partialDeepStrictEqual(defaults.thresholds.initial, { mode: 'absolute' });
});

test('Inspect exports retain metadata and query groups across unsorted time columns', () => {
  const frame = (refId: string, times: Array<number | null>) => ({
    schema: {
      refId,
      fields: [
        { name: 'Time', type: 'time' },
        { name: 'Load', type: 'number', labels: { host: 'db' } },
      ],
    },
    data: { values: [times, times.map(() => 42)] },
  });
  const frames = [frame('B', [4000, null]), frame('A', [3000, 1000]), frame('B', [2000])];
  const data = readData(frames);
  assert.deepEqual(data.range, { from: 1000, to: 4000 });
  assert.deepEqual(data.results.B.frames, [frames[0], frames[2]]);
  assert.deepEqual(data.results.A.frames, [frames[1]]);
  const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema);
  assert.ok(validate({ ...config(0), data, theme: 'dark' }), JSON.stringify(validate.errors));
  assert.equal(readData(data), data);
  assert.deepEqual(readData(frames[2]).range, { from: -28000, to: 32000 });
});

test('a single untimed frame uses the current range and rejects mismatched columns', () => {
  const range = { from: 1, to: 2 };
  const frame = { schema: { fields: [{ name: 'Value', type: 'number' }] }, data: { values: [[42]] } };
  const data = readData(frame, range);
  assert.deepEqual(data.range, range);
  assert.deepEqual(data.results.A.frames, [frame]);
  assert.throws(() => readData({ ...frame, data: { values: [] } }), /column/);
  assert.throws(() => readData({ series: [] }), /DataFrame JSON/);
});

test('large line and scatter inputs retain all samples before renderer limits', () => {
  for (const [name, width, length] of [
    ['wide', 500, 1000],
    ['deep', 20, 5000],
    ['downsample', 1, 100000],
    ['scatter', 1, 5000],
  ] as const) {
    const [frame] = workloads[name](0, 21_600_000);
    assert.equal(frame.data.values.length, width + 1);
    assert.ok(frame.data.values.every((column) => column.length === length));
  }
  const [chain] = workloads.stack();
  assert.equal(chain.data.values[0].at(-1), 2499);
});

test('heatmap workloads include dense cells and a sparse first gap wider than the interval', () => {
  const [dense] = workloads.dense(0, 21_600_000);
  assert.equal(dense.data.values[0].length, 500_000);
  assert.equal(new Set<number | string>(dense.data.values[0]).size, 1000);
  assert.equal(new Set<number | string>(dense.data.values[1]).size, 500);
  const [sparse] = workloads.sparse(0, 21_600_000);
  const [time, lower, upper] = sparse.data.values;
  assert.ok(time.length > 100_000 && time.length < 110_000);
  assert.equal(sparse.schema.fields[0].config?.interval, 30000);
  assert.deepEqual([...new Set<number | string>(time)].slice(0, 3), [30000, 90000, 120000]);
  assert.ok(lower.every((value, i) => value < upper[i]));
});

test('Prometheus buckets arrive in descending order with cumulative counts', () => {
  const index = cases.findIndex((item) => item.workload === 'histogram');
  assert.partialDeepStrictEqual(config(index).panel, { targets: [{ refId: 'A', format: 'heatmap' }] });
  const frames = workloads.histogram(0, 21_600_000);
  assert.equal(frames.length, 64);
  assert.equal(frames[0].schema.fields[1].labels?.le, '+Inf');
  for (const [i, frame] of frames.entries()) {
    assert.equal(frame.schema.meta?.type, 'timeseries-multi');
    assert.equal(frame.data.values[1].length, 1000);
    if (i > 0) assert.ok(frame.data.values[1].every((n, j) => n <= frames[i - 1].data.values[1][j]));
  }
});
