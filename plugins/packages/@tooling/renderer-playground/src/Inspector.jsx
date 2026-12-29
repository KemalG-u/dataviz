import { applyFieldOverrides, FieldType, toDataFrame } from '@grafana/data';
import { TableNG } from '@grafana/table';
import { useTheme2 } from '@grafana/ui';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';

export function numericRows(data) {
  const rows = [];
  for (const [refId, result] of Object.entries(data.results)) {
    for (const frame of result.frames ?? []) {
      frame.schema.fields.forEach((field, index) => {
        if (field.type === 'number') {
          const values = frame.data.values[index];
          const latest = values.at(-1);
          rows.push([
            refId,
            field.name,
            values.filter((v) => v != null).length,
            typeof latest === 'number' ? latest : null,
          ]);
        }
      });
    }
  }
  return rows;
}

function tableFrame(rows, theme) {
  const field = (name, type, index, config) => ({ name, type, values: rows.map((row) => row[index]), config });
  const [data] = applyFieldOverrides({
    data: [
      toDataFrame({
        fields: [
          field('Query', FieldType.string, 0),
          field('Field', FieldType.string, 1),
          field('Samples', FieldType.number, 2, { decimals: 0 }),
          field('Latest', FieldType.number, 3, { decimals: 2, noValue: '—' }),
        ],
      }),
    ],
    fieldConfig: { defaults: {}, overrides: [] },
    replaceVariables: (value) => value,
    theme,
  });

  return data;
}

export function Inspector({ rows }) {
  const theme = useTheme2();
  const data = useMemo(() => tableFrame(rows, theme), [rows, theme]);
  const container = useRef(null);
  const [size, setSize] = useState({});
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry.contentRect));
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="panel-body" ref={container}>
      {size.width > 0 && size.height > 0 && (
        <TableNG data={data} width={size.width} height={size.height} tableRefreshEnabled />
      )}
    </div>
  );
}
