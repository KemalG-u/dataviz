import { registeredSeries } from 'test/registeredSeries';
import { graphic } from 'echarts/core';
import { HEATMAP_CELLS_SHAPE } from './extensions/heatmapCellsShape';
import { loadFamily } from './loadFamily';

it('shares pending family loads and adds modules and shapes only when requested', async () => {
  const gauge = loadFamily('gauge');
  expect(loadFamily('gauge')).toBe(gauge);
  await gauge;
  expect(registeredSeries('gauge')).toBeDefined();
  expect(registeredSeries('heatmap')).toBeUndefined();
  expect(graphic.getShapeClass(HEATMAP_CELLS_SHAPE)).toBeUndefined();

  await loadFamily('heatmap');
  expect(registeredSeries('heatmap')).toBeDefined();
  expect(graphic.getShapeClass(HEATMAP_CELLS_SHAPE)).toBeDefined();
  expect(registeredSeries('gauge')).toBeDefined();
  expect(registeredSeries('chord')).toBeUndefined();

  const timeline = loadFamily('timeline');
  expect(loadFamily('status-history')).toBe(timeline);
  await timeline;
});

it('can retry a failed family download', async () => {
  jest.doMock('./families/relations', () => {
    throw new Error('chunk unavailable');
  });
  try {
    await expect(loadFamily('relations')).rejects.toThrow('chunk unavailable');
  } finally {
    jest.dontMock('./families/relations');
  }
  await loadFamily('relations');
  expect(registeredSeries('chord')).toBeDefined();
});
