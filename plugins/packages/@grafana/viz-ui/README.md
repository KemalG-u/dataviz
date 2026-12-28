# @grafana/viz-ui

Install `@grafana/viz-ui` and `echarts@~6.1.0`. Resolve all ECharts imports to one installation.

## Register extensions

The `/echarts` entry provides registration and its types. It imports no ECharts implementation. Each renderer selects its own native modules and extensions.

```ts
import * as core from 'echarts/core';
import { LineChart } from 'echarts/charts';
import { GridComponent } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { initializeECharts, type EChartsExtension } from '@grafana/viz-ui/echarts';

const { register } = initializeECharts(core, [LineChart, GridComponent, CanvasRenderer]);

export function installExtension(extension: EChartsExtension) {
  register(extension);
}
```

Pass an array of extensions as the third argument to install them during initialization. Hooks run synchronously. Include every extension with a `beforeUse` hook on the first call, before installing the native modules it must precede. Use the returned `register` for extensions that only need `afterUse`.

Calling `initializeECharts` again can add native modules. ECharts deduplicates native installers by reference. Extensions use a stable `id` and a numeric `revision` per core. Repeating the same pair is safe across bundles. Change the revision when the registration becomes incompatible.

Registration rejects conflicting revisions and recursive calls. A failed early hook or native installation requires a fresh runtime. A failed late hook prevents retrying that extension on the same core.
