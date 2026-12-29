import type { ChartFamily } from './charts/autoSeriesType';
import { type ModuleFamily, moduleFamily } from './charts/moduleFamily';

const loaders = {
  cartesian: () => import(/* webpackChunkName: "family-cartesian" */ './families/cartesian'),
  heatmap: () => import(/* webpackChunkName: "family-heatmap" */ './families/heatmap'),
  timeline: () => import(/* webpackChunkName: "family-timeline" */ './families/timeline'),
  'part-to-whole': () => import(/* webpackChunkName: "family-part-to-whole" */ './families/part-to-whole'),
  multivariate: () => import(/* webpackChunkName: "family-multivariate" */ './families/multivariate'),
  hierarchy: () => import(/* webpackChunkName: "family-hierarchy" */ './families/hierarchy'),
  relations: () => import(/* webpackChunkName: "family-relations" */ './families/relations'),
  geo: () => import(/* webpackChunkName: "family-geo" */ './families/geo'),
  stream: () => import(/* webpackChunkName: "family-stream" */ './families/stream'),
  gauge: () => import(/* webpackChunkName: "family-gauge" */ './families/gauge'),
  stat: () => import(/* webpackChunkName: "family-stat" */ './families/stat'),
} satisfies Record<ModuleFamily, () => Promise<{ register(): void }>>;

const loads = new Map<ModuleFamily, Promise<void>>();

// Share work across panels. A failed chunk fetch can retry on the next mount.
export function loadFamily(family: ChartFamily): Promise<void> {
  const key = moduleFamily[family];
  const existing = loads.get(key);
  if (existing) {
    return existing;
  }
  const loading = loaders[key]().then((m) => m.register());
  loads.set(key, loading);
  loading.catch(() => loads.delete(key));
  return loading;
}
