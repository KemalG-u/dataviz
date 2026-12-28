# @grafana/viz-ui

Install `@grafana/viz-ui` and `echarts@~6.1.0`. Resolve all ECharts imports to one installation. The host initializes the core before exposing it to panels.

## Full panel preset

The shared panel and standalone renderer support every panel family. Use the same preset in a host that shares its ECharts runtime with them.

```ts
import * as core from 'echarts/core';
import { initializeECharts } from '@grafana/viz-ui/echarts';
import { defaultModules, defaultExtensions } from '@grafana/viz-ui/echarts/defaults';

initializeECharts(core, defaultModules, defaultExtensions);
```

## Select modules and extensions

The `/echarts` entry has no runtime imports from ECharts. Import the native modules and Grafana extensions that your renderer uses. This example adds heatmap support to a line renderer before drawing the first binned heatmap.

```ts
import * as core from 'echarts/core';
import { LineChart, CustomChart } from 'echarts/charts';
import { GridComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { initializeECharts, registerLinePlotGradients } from '@grafana/viz-ui/echarts';

const { register } = initializeECharts(core, [LineChart, GridComponent, CanvasRenderer], [registerLinePlotGradients]);

export async function addHeatmapCells() {
  const { registerHeatmapCellsShape } = await import('@grafana/viz-ui/echarts');
  core.use([CustomChart]);
  register(registerHeatmapCellsShape);
}
```

Calling `initializeECharts` again can add native modules. ECharts deduplicates native installers by reference. Grafana extensions use a stable `id` and a numeric `revision` per core. Repeating the same pair is safe across bundles. Change the revision when the registration becomes incompatible.

Hooks run synchronously. Include `registerEdgeLabels` on the first call with `LabelLayout`. Its fade-in hook must run before ECharts installs the layout stage and its repair hook must run afterward. Supply any extension with a `beforeUse` hook at initialization. Use the returned `register` for extensions that only need `afterUse`, including `registerChordFill`, `registerAxisEndLabels`, `registerLinePlotGradients` and `registerHeatmapCellsShape`.

Registration rejects conflicting revisions and recursive calls. A failed early hook or native installation requires a fresh runtime. A failed late hook prevents retrying that extension on the same core.

## Panel helpers

- `getPlotGradient`, `getScaleGradient` and `getScaleGradientStops` for line and area fills
- `HEATMAP_CELLS_SHAPE` for large binned heatmaps
- `revealEdgeLabelsFor` and `revealEdgeLabelsForLegend` for chart and legend focus
