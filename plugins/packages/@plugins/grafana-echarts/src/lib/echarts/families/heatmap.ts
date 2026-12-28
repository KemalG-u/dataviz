import { CustomChart, HeatmapChart, LineChart } from 'echarts/charts';
import { VisualMapContinuousComponent, VisualMapPiecewiseComponent } from 'echarts/components';
import { registerHeatmapCellsShape } from '../extensions/heatmapCellsShape';
import { registerGrid } from './grid';

export function register() {
  registerGrid(
    [CustomChart, HeatmapChart, LineChart, VisualMapContinuousComponent, VisualMapPiecewiseComponent],
    [registerHeatmapCellsShape]
  );
}
