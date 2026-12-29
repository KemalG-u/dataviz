import { type ValueFormatter } from '@grafana/data';
import { SortOrder } from '@grafana/schema';
import { buildSyncedSeriesTooltip, joinTimes, seriesAtTime, type SyncedSeries } from './synced';

const T0 = Date.UTC(2024, 0, 1);
const MINUTE = 60_000;
const at = (minutes: number) => T0 + minutes * MINUTE;
/** A plot with 4 px for each minute, so the limit of 15 px at a null is 3.75 minutes. */
const timeToX = (time: number) => ((time - T0) / MINUTE) * 4;

const series = (
  name: string,
  minutes: number[],
  values: Array<number | null>,
  { color = 'red', nulls = 'expand' }: Partial<Pick<SyncedSeries, 'color' | 'nulls'>> = {}
): SyncedSeries => ({ name, color, x: minutes.map(at), values, nulls });

/** A series with a point at each `step` minutes from 0 to 60, with the minute plus `base` as its value. */
const everyMinutes = (name: string, step: number, base: number) => {
  const minutes = Array.from({ length: 60 / step + 1 }, (_, i) => i * step);
  return series(
    name,
    minutes,
    minutes.map((minute) => base + minute)
  );
};

const formatValue: ValueFormatter = (value) => ({ text: `${value}` });

describe('seriesAtTime', () => {
  const valuesAt = (all: SyncedSeries[], minute: number) => {
    const result = seriesAtTime(all, joinTimes(all), at(minute), timeToX);
    return (
      result && {
        minute: (result.time - T0) / MINUTE,
        values: Object.fromEntries(
          result.items.map(({ seriesIndex, dataIndex }) => [all[seriesIndex].name, all[seriesIndex].values[dataIndex]])
        ),
      }
    );
  };

  it('gives the value of each series at the time nearest to the pointer', () => {
    const all = [series('a', [0, 10, 20], [1, 2, 3]), series('b', [0, 10, 20], [4, 5, 6])];

    expect(valuesAt(all, 12)).toEqual({ minute: 10, values: { a: 2, b: 5 } });
  });

  it('takes the earlier time when two times are at the same distance', () => {
    const all = [series('a', [14], [1]), series('b', [10], [2])];

    expect(valuesAt(all, 12)).toEqual({ minute: 10, values: { a: 1, b: 2 } });
  });

  it('gives nothing when no series has a value', () => {
    expect(valuesAt([series('a', [], [])], 1)).toBeNull();
    expect(valuesAt([series('a', [0, 10], [null, null])], 1)).toBeNull();
  });

  // The table of https://github.com/grafana/dataviz/issues/1050, and a time between two points.
  it.each([
    [0, 0, 1000],
    [10, 10, 1000],
    [30, 30, 1000],
    [32, 30, 1000],
    [36, 40, 1060],
    [40, 40, 1060],
    [60, 60, 1060],
  ])('gives a series with a longer step at its own nearest point (minute %i)', (minute, dense, sparse) => {
    const all = [everyMinutes('dense', 10, 0), everyMinutes('sparse', 60, 1000)];

    expect(valuesAt(all, minute)?.values).toEqual({ dense, sparse });
  });

  // The rows are the times of both series: 0, 10, 15, 20, 30 and so on. The values are those of Grafana 13.3.
  it.each([
    [10, 10, 1000],
    [15, 10, 1015],
    [20, 20, 1015],
    [30, 30, 1030],
    [40, 40, 1030],
    [45, 40, 1045],
    [50, 50, 1045],
  ])('counts the distance of a point in rows, not in time (minute %i)', (minute, dense, b15) => {
    const all = [everyMinutes('dense', 10, 0), everyMinutes('b15', 15, 1000)];

    expect(valuesAt(all, minute)?.values).toEqual({ dense, b15 });
  });

  describe('null values', () => {
    const gap = [series('a', [0, 5, 10], [1, null, 3])];

    it('takes the nearest value in 15 px of the pointer', () => {
      expect(valuesAt(gap, 3)).toEqual({ minute: 5, values: { a: 1 } });
      expect(valuesAt(gap, 7)).toEqual({ minute: 5, values: { a: 3 } });
    });

    it('leaves the series out when no value is in 15 px', () => {
      expect(valuesAt(gap, 5)).toBeNull();
      expect(valuesAt([...gap, series('b', [0, 5, 10], [4, 5, 6])], 5)?.values).toEqual({ b: 5 });
    });

    const withGap = (nulls: SyncedSeries['nulls']) => [
      everyMinutes('dense', 10, 0),
      series('sparse', [0, 30, 60], [1000, null, 1060], { nulls }),
    ];

    it('leaves the series out in the rows next to a null, because core expands the null', () => {
      expect(valuesAt(withGap('expand'), 10)?.values).toEqual({ dense: 10 });
      expect(valuesAt(withGap('expand'), 30)?.values).toEqual({ dense: 30 });
      expect(valuesAt(withGap('expand'), 50)?.values).toEqual({ dense: 50 });
      expect(valuesAt(withGap('expand'), 58)?.values).toEqual({ dense: 60, sparse: 1060 });
    });

    it('leaves a bar series out only in the row of the null', () => {
      expect(valuesAt(withGap('retain'), 10)?.values).toEqual({ dense: 10, sparse: 1000 });
      expect(valuesAt(withGap('retain'), 30)?.values).toEqual({ dense: 30 });
      expect(valuesAt(withGap('retain'), 50)?.values).toEqual({ dense: 50, sparse: 1060 });
    });

    it('shows the nearest value of a series that connects its nulls', () => {
      expect(valuesAt(withGap('remove'), 30)?.values).toEqual({ dense: 30, sparse: 1000 });
      expect(valuesAt(withGap('remove'), 40)?.values).toEqual({ dense: 40, sparse: 1060 });
    });

    it('keeps the limit for a series that connects its nulls when all series have the same times', () => {
      expect(valuesAt([series('a', [0, 5, 10], [1, null, 3], { nulls: 'remove' })], 5)).toBeNull();
    });
  });
});

describe('buildSyncedSeriesTooltip', () => {
  const build = (all: SyncedSeries[], rowOptions = {}) =>
    buildSyncedSeriesTooltip(() => ({
      series: all,
      resolveValueFormatter: () => formatValue,
      rowOptions,
      timeZone: 'utc',
    }));

  it('shows each series at the time under the header of that time, as an All tooltip', () => {
    const model = build([
      series('a', [0, 10], [1, 2], { color: 'red' }),
      series('b', [0, 10], [3, 4], { color: 'blue' }),
    ])(at(11), timeToX);

    expect(model?.header.value).toBe('2024-01-01 00:10:00');
    expect(model?.rows.map(({ label, value, color }) => [label, value, color])).toEqual([
      ['a', '2', 'red'],
      ['b', '4', 'blue'],
    ]);
  });

  it('applies the sort and the hide zeros options of the panel tooltip', () => {
    const tooltip = build([series('a', [0], [1]), series('b', [0], [0]), series('c', [0], [5])], {
      sort: SortOrder.Descending,
      hideZeros: true,
    });

    expect(tooltip(at(0), timeToX)?.rows.map(({ label }) => label)).toEqual(['c', 'a']);
  });

  it('gives no tooltip when no row is left', () => {
    expect(build([series('a', [0], [0])], { hideZeros: true })(at(0), timeToX)).toBeNull();
  });

  it('reads the series at the first call only, and gives the same model for the same points', () => {
    const prepare = jest.fn(() => ({
      series: [series('a', [0, 10], [1, 2])],
      resolveValueFormatter: () => formatValue,
      rowOptions: {},
      timeZone: 'utc',
    }));
    const tooltip = buildSyncedSeriesTooltip(prepare);

    expect(prepare).not.toHaveBeenCalled();
    const first = tooltip(at(9), timeToX);
    expect(tooltip(at(11), timeToX)).toBe(first);
    expect(tooltip(at(1), timeToX)).not.toBe(first);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it('changes the model when the pointer goes to the other side of a null', () => {
    const tooltip = build([series('a', [0, 5, 10], [1, null, 3])]);

    expect(tooltip(at(3), timeToX)?.rows[0].value).toBe('1');
    expect(tooltip(at(7), timeToX)?.rows[0].value).toBe('3');
  });
});
