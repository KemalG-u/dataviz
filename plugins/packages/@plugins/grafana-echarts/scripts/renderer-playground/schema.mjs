// Build editor hints from the same chart options catalog as the local renderer.
import { readFileSync } from 'node:fs';
import { panels as examples } from './examples.mjs';

const { charts, panels } = JSON.parse(readFileSync(new URL('../../dist-renderer/chart-options.json', import.meta.url)));
const catalog = {
  line: 'timeseries',
  bar: 'barchart',
  scatter: 'timeseries',
  effectScatter: 'timeseries',
  pie: 'piechart',
  donut: 'piechart',
  graph: 'nodeGraph',
  map: 'geomap',
  matrix: 'heatmap',
  stateTimeline: 'state-timeline',
  statusHistory: 'status-history',
};

function addHints(node, entries) {
  for (const { path, description, schema, default: initial } of entries) {
    let parent = node;
    for (const name of path.split('.')) {
      parent = (parent.props ??= {})[name] ??= {};
    }
    Object.assign(parent, {
      description,
      initial,
      type: schema.type,
      values: schema.enum ?? (schema.type === 'boolean' ? [true, false] : undefined),
    });
  }
}

export const root = {};
for (const [kind, panel] of Object.entries(examples)) {
  const chart = charts[catalog[kind] ?? kind];
  const options = { props: {} };
  const defaults = {
    props: { unit: { type: 'string' }, decimals: { type: 'number' }, min: { type: 'number' }, max: { type: 'number' } },
  };
  if (chart) {
    addHints(options, chart.options);
    addHints(defaults, chart.fieldConfig);
  }
  const family = (root[panel.type] ??= {});
  const series = panel.options.seriesType;
  if (series) {
    options.props.seriesType = {
      values: [
        ...new Set(
          Object.values(examples)
            .filter((p) => p.type === panel.type)
            .map((p) => p.options.seriesType)
        ),
      ],
    };
  }
  family[series ?? 'default'] ??= {
    props: {
      specVersion: { values: [1] },
      panel: {
        props: {
          type: { values: Object.keys(panels) },
          title: { type: 'string' },
          options,
          fieldConfig: { props: { defaults, overrides: { items: {} } }, initial: { defaults: {}, overrides: [] } },
          targets: { initial: [{ refId: 'A' }], items: { props: { refId: { type: 'string' } } } },
        },
      },
    },
  };
}
