import { ScaleDistribution, VizOrientation } from '@grafana/schema';
import { cleanup } from '@testing-library/react';
import { barRects, categoryFrame, drawnTexts, renderBars } from 'test/barCanvas';
import { X_TICK_LABEL_GAP } from 'lib/echarts/axes/xTickSpacing';
import { measureTextWidth } from 'lib/grafana/fitFontSize';
import { theme } from 'test/panel';

// Orientation (core Bar chart `orientation`): Auto turns the bars in a panel
// taller than wide, Horizontal and Vertical force it, and only a bar panel turns.
// Core: public/app/plugins/panel/barchart/BarChartPanel.tsx.

const frame = () => categoryFrame([{ name: 'A', values: [10, 20, 30, 40] }]);

const labelWidth = (text: string) =>
  measureTextWidth({ text, fontSize: 12, fontFamily: theme.typography.fontFamily }) ?? 0;

/** The byte tick labels of the value axis of horizontal bars, from left to right. */
const byteTicks = async (...args: Parameters<typeof renderBars>) =>
  drawnTexts((await renderBars(...args)).axis)
    .filter(({ text }) => /^[\d.]+ [kMG]?B$/.test(text))
    .sort((a, b) => a.x - b.x);

/** True when the longest bar is wider than tall. */
const isHorizontal = async (...args: Parameters<typeof renderBars>) => {
  const rects = barRects((await renderBars(...args)).series);
  const longest = rects.reduce((best, rect) => (rect.width * rect.height > best.width * best.height ? rect : best));
  return longest.width > longest.height;
};

describe('bar orientation', () => {
  it('turns Auto bars in a panel taller than wide', async () => {
    expect(await isHorizontal([frame()], { orientation: VizOrientation.Auto }, { width: 300, height: 600 })).toBe(true);
    expect(await isHorizontal([frame()], { orientation: VizOrientation.Auto }, { width: 600, height: 300 })).toBe(
      false
    );
  });

  it('forces the direction with Horizontal and Vertical', async () => {
    expect(await isHorizontal([frame()], { orientation: VizOrientation.Horizontal })).toBe(true);
    expect(await isHorizontal([frame()], { orientation: VizOrientation.Vertical }, { width: 300, height: 600 })).toBe(
      false
    );
  });

  it('draws the first category at the top of horizontal bars, as core', async () => {
    const { axis, grid } = await renderBars([frame()], { orientation: VizOrientation.Horizontal });
    const labels = [...drawnTexts(axis), ...drawnTexts(grid)].filter(({ text }) => /^Q\d$/.test(text));
    const top = labels.reduce((best, label) => (label.y < best.y ? label : best));
    expect(top.text).toBe('Q1');
  });

  it('draws the threshold lines across the value axis of horizontal bars', async () => {
    const withThresholds = categoryFrame([
      {
        name: 'A',
        values: [10, 20, 30, 40],
        config: {
          thresholds: {
            mode: 'absolute',
            steps: [
              { value: -Infinity, color: 'green' },
              { value: 25, color: 'red' },
            ],
          },
          custom: { thresholdsStyle: { mode: 'line' } },
        },
      },
    ]);
    // Mark lines paint on the grid layer.
    const { grid } = await renderBars([withThresholds], { orientation: VizOrientation.Horizontal });
    const red = theme.visualization.getColorByName('red').toLowerCase();
    // The red line runs from one point to another at the same x.
    const start = grid.findIndex((event) => event.type === 'strokeStyle' && event.props.value === red);
    const path = grid
      .slice(start)
      .filter((event) => event.type === 'moveTo' || event.type === 'lineTo')
      .slice(0, 2);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(Number(path[0].props.x)).toBeCloseTo(Number(path[1].props.x), 0);
    expect(Number(path[0].props.y)).not.toBeCloseTo(Number(path[1].props.y), 0);
  });

  it('keeps a category line chart upright', async () => {
    const { axis, grid } = await renderBars([frame()], { seriesType: 'line', orientation: VizOrientation.Horizontal });
    // The categories stay on one row along x.
    const labels = [...drawnTexts(axis), ...drawnTexts(grid)].filter(({ text }) => /^Q\d$/.test(text));
    expect(labels).toHaveLength(4);
    expect(new Set(labels.map(({ y }) => Math.round(y))).size).toBe(1);
  });

  // #1363
  it.each([
    { name: 'short names', width: 340, values: [1e9, 4e8, 2e8, 1e8] },
    { name: 'a range just above a tick', width: 340, values: [1.23e9, 4e8, 2e8, 1e8] },
    {
      name: 'long names',
      width: 340,
      values: [1.23e9, 4e8, 2e8, 1e8],
      labels: ['a long category name', 'b', 'c', 'd'],
    },
    { name: 'a wide panel', width: 600, values: [9.87e8, 4e8, 2e8, 1e8] },
    { name: 'a fixed Max far above the data', width: 340, values: [5, 4, 3, 2], max: 8e8 },
    {
      name: 'a wide name and a longer narrow name',
      width: 400,
      values: [1.23e9, 4e8, 2e8, 1e8],
      labels: ['WWWWWWWWWWWW', 'iiiiiiiiiiiiiiii', 'c', 'd'],
    },
  ])('keeps the byte labels of horizontal bars apart, from 0 B: $name', async ({ width, values, labels, max }) => {
    const bytes = categoryFrame([{ name: 'A', values, config: { unit: 'decbytes', max } }], labels);
    const { axis } = await renderBars(
      [bytes],
      { orientation: VizOrientation.Horizontal, showValues: 'never' },
      { width, height: 300 }
    );
    const ticks = drawnTexts(axis)
      .filter(({ text }) => /^[\d.]+ [kMG]?B$/.test(text))
      .sort((a, b) => a.x - b.x);
    const widthOf = (text: string) =>
      measureTextWidth({ text, fontSize: 12, fontFamily: theme.typography.fontFamily }) ?? 0;

    expect(ticks[0].text).toBe('0 B');
    expect(ticks.length).toBeGreaterThan(2);
    const steps = ticks.slice(1).map((tick, i) => tick.x - ticks[i].x);
    const last = ticks[ticks.length - 1];
    expect(last.x + widthOf(last.text) / 2).toBeLessThanOrEqual(width);
    // The labels are centered on their ticks, and no label is missing between two others.
    steps.forEach((step, i) => expect(step).toBeGreaterThan((widthOf(ticks[i].text) + widthOf(ticks[i + 1].text)) / 2));
    steps.forEach((step) => expect(step).toBeCloseTo(steps[0], 0));
  });

  // The last label makes the axis shorter, so the tick step must be for the shorter axis.
  it.each([
    { name: 'long names', values: [1.23e9, 4e8, 2e8, 1e8], labels: ['a long category name', 'b', 'c', 'd'] },
    { name: 'short names', values: [4.4e8, 4e8, 2e8, 1e8] },
  ])('keeps the tick label gap of horizontal bars at each width: $name', async ({ values, labels }) => {
    const bytes = categoryFrame([{ name: 'A', values, config: { unit: 'decbytes' } }], labels);
    for (const width of [220, 240, 340, 480, 620]) {
      const ticks = await byteTicks(
        [bytes],
        { orientation: VizOrientation.Horizontal, showValues: 'never' },
        { width, height: 300 }
      );
      cleanup();
      ticks.slice(1).forEach((tick, i) => {
        const gap = tick.x - ticks[i].x - (labelWidth(ticks[i].text) + labelWidth(tick.text)) / 2;
        expect({ width, gap: Math.max(gap, X_TICK_LABEL_GAP - 0.5) }).toEqual({ width, gap });
      });
    }
  });

  it('keeps the last tick label of horizontal bars in the space for the bar values', async () => {
    const bytes = categoryFrame([{ name: 'A', values: [9.7e8, 4e8, 2e8, 1e8], config: { unit: 'decbytes' } }]);
    const ticks = await byteTicks(
      [bytes],
      { orientation: VizOrientation.Horizontal, showValues: 'always' },
      { width: 340, height: 300 }
    );
    const last = ticks[ticks.length - 1];
    const rightSpace = 340 - (last.x + labelWidth(last.text) / 2);

    // Four times the font size is kept for the bar values. The label must not add its own space to it.
    expect(rightSpace).toBeGreaterThanOrEqual(0);
    expect(rightSpace).toBeLessThan(48);
  });

  it.each([ScaleDistribution.Log, ScaleDistribution.Symlog])(
    'keeps a wide last label of horizontal bars in the panel on a %s axis',
    async (type) => {
      const config = { unit: 'suffix: requests per second', custom: { scaleDistribution: { type, log: 10 } } };
      const wide = categoryFrame([{ name: 'A', values: [1000, 100, 10, 1], config }]);
      const { axis } = await renderBars(
        [wide],
        { orientation: VizOrientation.Horizontal, showValues: 'always' },
        { width: 800, height: 300 }
      );
      const ticks = drawnTexts(axis).filter(({ text }) => text.endsWith('requests per second'));
      const right = Math.max(...ticks.map(({ text, x }) => x + labelWidth(text) / 2));
      expect(ticks.length).toBeGreaterThan(1);
      expect(right).toBeLessThanOrEqual(800);
    }
  );

  it('keeps the tick label gap of horizontal bars with a wide lowest label', async () => {
    const config = { unit: 'suffix: requests', min: -1000 };
    const negative = categoryFrame([{ name: 'A', values: [950, 400, 200, 100], config }], ['a', 'b', 'c', 'd']);
    for (const width of [260, 360, 480, 620]) {
      const { axis } = await renderBars(
        [negative],
        { orientation: VizOrientation.Horizontal, showValues: 'never' },
        { width, height: 300 }
      );
      const ticks = drawnTexts(axis)
        .filter(({ text }) => text.endsWith('requests'))
        .sort((a, b) => a.x - b.x);
      cleanup();
      ticks.slice(1).forEach((tick, i) => {
        const gap = tick.x - ticks[i].x - (labelWidth(ticks[i].text) + labelWidth(tick.text)) / 2;
        expect({ width, gap: Math.max(gap, X_TICK_LABEL_GAP - 0.5) }).toEqual({ width, gap });
      });
    }
  });

  it('keeps no space for an axis name that the panel does not draw', async () => {
    const values = [9.7e8, 4e8, 2e8, 1e8];
    // One axis for the unit: it takes the name of the first field only.
    const named = categoryFrame([
      { name: 'A', values, config: { unit: 'decbytes' } },
      { name: 'B', values, config: { unit: 'decbytes', custom: { axisLabel: 'Size' } } },
    ]);
    const ticks = await byteTicks(
      [named],
      { orientation: VizOrientation.Horizontal, showValues: 'always' },
      { width: 340, height: 300 }
    );
    const last = ticks[ticks.length - 1];
    expect(340 - (last.x + labelWidth(last.text) / 2)).toBeLessThan(48);
  });
});
