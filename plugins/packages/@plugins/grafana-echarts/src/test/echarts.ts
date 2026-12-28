// Direct chart tests bypass both lazy entry points.
import type { ChartFamily } from 'lib/echarts/charts/autoSeriesType';
import { loadFamily } from 'lib/echarts/loadFamily';

const families: ChartFamily[] = [
  'cartesian',
  'heatmap',
  'timeline',
  'part-to-whole',
  'multivariate',
  'hierarchy',
  'relations',
  'geo',
  'stream',
  'gauge',
  'stat',
];
beforeAll(async () => {
  await Promise.all(families.map(loadFamily));
});
export { init, type EChartsType } from 'lib/echarts/echarts';
