import {
  getCoreYAxisTicks,
  getCoreYRange,
  getCoreYTickIncrement,
  getLabelTickIncrement,
  getSeriesExtents,
  getTicksInRange,
  getYTickDecimals,
  getYTickSpace,
} from 'lib/echarts/axes/yTicks';

// The expected values follow `uPlot.rangeNum` and `findIncr` (uPlot 1.6) with the core config.
describe('getCoreYRange', () => {
  it('pads the data by 10% and rounds to a tenth of the magnitude', () => {
    expect(getCoreYRange({ dataMin: 1, dataMax: 4 })).toEqual([0.7, 4.3]);
    expect(getCoreYRange({ dataMin: 5, dataMax: 25 })).toEqual([3, 27]);
  });

  it('stops the pad at 0 for positive data', () => {
    expect(getCoreYRange({ dataMin: 0.2, dataMax: 10 })).toEqual([0, 11]);
  });

  it('extends the range to a soft limit', () => {
    expect(getCoreYRange({ dataMin: 1, dataMax: 4, softMax: 10 })).toEqual([0.7, 10]);
    expect(getCoreYRange({ dataMin: 5, dataMax: 25, softMin: 0 })).toEqual([0, 27]);
  });

  it('pins the hard limits', () => {
    expect(getCoreYRange({ dataMin: 1, dataMax: 4, hardMin: 0, hardMax: 5 })).toEqual([0, 5]);
  });

  it('opens a flat line from 0', () => {
    expect(getCoreYRange({ dataMin: 5, dataMax: 5 })).toEqual([0, 10]);
  });

  it('rounds the range to integers with 0 decimals', () => {
    expect(getCoreYRange({ dataMin: 1, dataMax: 4, decimals: 0 })).toEqual([0, 5]);
  });
});

describe('getCoreYTickIncrement', () => {
  it('uses the tick space of the axis length', () => {
    expect(getYTickSpace(300)).toBe(30);
    expect(getYTickSpace(150)).toBe(15);
  });

  it('selects the smallest step of 1, 2, 2.5 or 5 that keeps the tick space', () => {
    expect(getCoreYTickIncrement(0.7, 4.3, 300)).toBe(0.5);
    expect(getCoreYTickIncrement(0.7, 4.3, 120)).toBe(0.5);
    expect(getCoreYTickIncrement(0.7, 4.3, 600)).toBe(0.2);
    expect(getCoreYTickIncrement(3, 27, 300)).toBe(2.5);
  });

  it('has no step for an empty range or axis', () => {
    expect(getCoreYTickIncrement(1, 1, 300)).toBeUndefined();
    expect(getCoreYTickIncrement(0, 1, 0)).toBeUndefined();
  });

  it('has no step for a range so small that the tick space of it is 0', () => {
    expect(getCoreYTickIncrement(0, Number.MIN_VALUE, 400)).toBeUndefined();
  });

  it('gives the decimals of the step', () => {
    expect(getYTickDecimals(0.5)).toBe(1);
    expect(getYTickDecimals(0.25)).toBe(2);
    expect(getYTickDecimals(5)).toBeUndefined();
  });
});

describe('getCoreYAxisTicks', () => {
  it('gives the range and the multiples of the step in it', () => {
    expect(getCoreYAxisTicks({ dataMin: 1, dataMax: 4 }, 300)).toEqual({
      min: 0.7,
      max: 4.3,
      ticks: [1, 1.5, 2, 2.5, 3, 3.5, 4],
      decimals: 1,
    });
    expect(getCoreYAxisTicks({ dataMin: 100, dataMax: 120 }, 120).ticks).toEqual([100, 105, 110, 115, 120]);
  });

  it('has no ticks without a step', () => {
    expect(getCoreYAxisTicks({ dataMin: 1, dataMax: 4 }, 0)).toEqual({ min: 0.7, max: 4.3 });
  });

  // Regression: a step below 1e-12 rounded to 0 at 12 decimals, and the loop of the ticks did not end.
  it('gives the ticks of a range below 1e-12, at the decimals of the step', () => {
    expect(getCoreYAxisTicks({ dataMin: 0, dataMax: 1e-12, softMin: 0 }, 300)).toEqual({
      min: 0,
      max: 1.1e-12,
      ticks: [0, 2e-13, 4e-13, 6e-13, 8e-13, 1e-12],
      decimals: 13,
    });
  });
});

describe('getTicksInRange', () => {
  it('gives the multiples of a step below 1e-12', () => {
    expect(getTicksInRange(0, 3e-13, 1e-13)).toEqual([0, 1e-13, 2e-13, 3e-13]);
  });

  it('removes the float error of a multiple', () => {
    expect(getTicksInRange(0, 0.5, 0.1)).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(getTicksInRange(-0.2, 0.2, 0.1)).toEqual([-0.2, -0.1, 0, 0.1, 0.2]);
  });

  it('gives no ticks for a step that does not advance, and for more ticks than an axis can draw', () => {
    expect(getTicksInRange(0, 1, 0)).toEqual([]);
    expect(getTicksInRange(0, 1, -1)).toEqual([]);
    expect(getTicksInRange(0, 1, NaN)).toEqual([]);
    expect(getTicksInRange(0, 1, 1e-9)).toEqual([]);
    expect(getTicksInRange(2, 1, 1)).toEqual([]);
  });
});

describe('getLabelTickIncrement', () => {
  it('gives the smallest step with space for the widest label', () => {
    // 300 px for 0 to 100: a step of 20 has 60 px, and a step of 25 has 75 px.
    expect(getLabelTickIncrement(0, 100, 300, () => 60)).toBe(20);
    expect(getLabelTickIncrement(0, 100, 300, () => 61)).toBe(25);
    expect(getLabelTickIncrement(0, 100, 300, (tick) => (tick === 80 ? 61 : 20))).toBe(25);
  });

  it('counts the ticks of the range that ECharts rounds to the step', () => {
    // 0 to 123 with a step of 25 ends at 125: 5 steps of 60 px.
    expect(getLabelTickIncrement(0, 123, 300, () => 60)).toBe(25);
    expect(getLabelTickIncrement(-40, 100, 300, () => 60)).toBe(50);
  });

  it('gives a step of the full range when no two labels fit', () => {
    expect(getLabelTickIncrement(0, 100, 300, () => 1000)).toBe(100);
  });

  it('gives no step without a range or a layout', () => {
    expect(getLabelTickIncrement(5, 5, 300, () => 60)).toBeUndefined();
    expect(getLabelTickIncrement(0, Infinity, 300, () => 60)).toBeUndefined();
    expect(getLabelTickIncrement(0, 100, 0, () => 60)).toBeUndefined();
  });

  it('ends for a range near the smallest and the largest number', () => {
    expect(getLabelTickIncrement(0, Number.MIN_VALUE, 400, () => 60)).toBeUndefined();
    expect(getLabelTickIncrement(0, Number.MAX_VALUE, 10, () => 60)).toBeUndefined();
    expect(getLabelTickIncrement(0, Number.MAX_VALUE, 400, () => 60)).toBeUndefined();
    expect(getLabelTickIncrement(0, 1e-320, 400, () => 60)).toBeGreaterThan(0);
    expect(getLabelTickIncrement(0, 1.7e308, 400, () => 60)).toBeUndefined();
    expect(getLabelTickIncrement(0, 1e308, 400, () => 60)).toBe(2e307);
  });
});

describe('getSeriesExtents', () => {
  it('reads the values of the data items', () => {
    expect(getSeriesExtents([{ data: [[0, 2], { value: [1, -1] }, [2, null]] }, { data: [] }])).toEqual([
      [-1, 2],
      undefined,
    ]);
  });

  it('adds the values of a stack at each x, positive and negative apart', () => {
    const extents = getSeriesExtents([
      {
        stack: 'a',
        data: [
          [0, 2],
          [1, -1],
        ],
      },
      {
        stack: 'a',
        data: [
          [0, 3],
          [1, -4],
        ],
      },
      { data: [[0, 1]] },
    ]);
    expect(extents).toEqual([
      [-1, 2],
      [-5, 5],
      [1, 1],
    ]);
  });
});
