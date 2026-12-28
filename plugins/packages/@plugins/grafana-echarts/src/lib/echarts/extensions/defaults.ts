import {
  BarChart,
  BoxplotChart,
  CandlestickChart,
  ChordChart,
  CustomChart,
  EffectScatterChart,
  FunnelChart,
  GaugeChart,
  GraphChart,
  HeatmapChart,
  LineChart,
  ParallelChart,
  PieChart,
  RadarChart,
  SankeyChart,
  ScatterChart,
  SunburstChart,
  ThemeRiverChart,
  TreemapChart,
} from 'echarts/charts';
import {
  AxisPointerComponent,
  BrushComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  ParallelComponent,
  RadarComponent,
  SingleAxisComponent,
  TitleComponent,
  TooltipComponent,
  VisualMapContinuousComponent,
  VisualMapPiecewiseComponent,
} from 'echarts/components';
import { LabelLayout, LegacyGridContainLabel } from 'echarts/features';
import { CanvasRenderer } from 'echarts/renderers';
import { registerAxisEndLabels } from './endLabels';
import { registerChordFill } from './chordFill';
import { registerEdgeLabels } from './edgeLabels';
import { registerHeatmapCellsShape } from './heatmapCellsShape';
import { registerLinePlotGradients } from './plotGradient';
import type { EChartsExtension, EChartsModules } from '@grafana/viz-ui/echarts';

// All families available to the shared panel and the standalone renderer.
// https://echarts.apache.org/handbook/en/basics/import
export const defaultModules: EChartsModules = [
  // Series renderers
  LineChart,
  BarChart,
  ScatterChart,
  EffectScatterChart,
  CandlestickChart, // multi-value cartesian: OHLC
  BoxplotChart, // multi-value cartesian: [min, Q1, median, Q3, max]
  PieChart,
  FunnelChart, // part-to-whole family: stacked trapezoids sharing the pie slice model
  GaugeChart, // gauge family: one arc for each value
  RadarChart,
  ParallelChart, // multivariate family: parallel coordinates (one axis per category, one polyline per field)
  TreemapChart, // hierarchy family: nested rectangles sized by value
  SunburstChart, // hierarchy family: radial rings sized by value
  // relations family: nodes + links. Self-contained — it ships its own `View`
  // coordinate system, so no extra component registration is needed.
  GraphChart,
  // relations family: the same node/link model laid out as weighted flow ribbons.
  // Also self-contained (box layout, no coordinate component). Note its layout
  // throws on cyclic input, which `converters/dag.ts` prevents.
  SankeyChart,
  // relations family: the same node/link model as a ring of arcs joined by ribbons.
  // Self-contained — it pins `coordinateSystem: 'none'`. New in ECharts 6.0.0, and
  // unrelated to the `chord` series removed in 3.x.
  ChordChart,
  ThemeRiverChart, // stream family: stacked ribbons over a single time axis
  CustomChart, // binned heatmap cells are drawn as a custom series
  HeatmapChart, // native series for the matrix heatmap layout (category x category grid)
  // Components
  GridComponent,
  TooltipComponent,
  LegendComponent,
  TitleComponent, // centered donut-center readout for the pie (label position: center)
  AxisPointerComponent,
  BrushComponent, // drag-select on the time axis for range zoom
  RadarComponent, // radar coordinate system
  ParallelComponent, // parallel-coordinates coordinate system (parallel + parallelAxis)
  // singleAxis coordinate system, required by themeRiver:
  // `ThemeRiverSeriesModel.dependencies` is `['singleAxis']` and `ThemeRiverChart`'s
  // own `install` does not register it, so the series would not lay out without this.
  SingleAxisComponent,
  VisualMapContinuousComponent, // heatmap color gradient
  VisualMapPiecewiseComponent, // heatmap color steps (core schemes)
  MarkLineComponent, // threshold lines on cartesian series
  MarkAreaComponent, // threshold filled regions on cartesian series
  // Not here: `GeoComponent`. The geo panel registers it with its basemap (`lib/echarts/geo/basemap.ts`),
  // because its GeoJSON parser has a `new Function` call that the standalone viz bundle must not contain.
  // Features
  LegacyGridContainLabel, // makes `grid.containLabel` work in ECharts 6
  LabelLayout, // the stage `series.labelLayout` (hideOverlap) needs — see the import
  // Renderer
  CanvasRenderer,
];

export const defaultExtensions: readonly EChartsExtension[] = [
  registerEdgeLabels,
  registerChordFill,
  registerLinePlotGradients,
  registerHeatmapCellsShape,
  registerAxisEndLabels,
];
