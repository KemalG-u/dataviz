# @grafana/viz-ui

Install `@grafana/viz-ui` and `echarts@~6.1.0` in the browser host. Initialize the shared ECharts runtime before exposing its modules to panels.

```ts
import * as core from 'echarts/core';
import { initializeECharts } from '@grafana/viz-ui/echarts';

initializeECharts(core);
```

Resolve all ECharts imports to the same installation. Repeated calls on one core are safe. Initialization throws if another initializer revision has run or a previous attempt failed. Reload the runtime before retrying after failure.

The same entry point exports the helpers used by panels:

- `getPlotGradient`, `getScaleGradient` and `getScaleGradientStops` for line and area fills
- `HEATMAP_CELLS_SHAPE` for large binned heatmaps
- `revealEdgeLabelsFor` and `revealEdgeLabelsForLegend` for chart and legend focus
