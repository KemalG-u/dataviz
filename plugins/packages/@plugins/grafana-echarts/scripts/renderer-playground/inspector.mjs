import { applyFieldOverrides, FieldType, getThemeById, toDataFrame } from '@grafana/data';
import { TableNG } from '@grafana/table';
import { ThemeContext } from '@grafana/ui';
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { cacheStore } from 'react-inlinesvg';
import icons from '../../dist-renderer-npm/icons.json';

// The editor and standalone renderer have separate Grafana UI icon caches.
for (const [key, content] of Object.entries(icons)) {
  cacheStore.set(`public/build/img/icons/${key}.svg`, { content, status: 'loaded' });
}

export function createInspector(container) {
  const root = createRoot(container);
  let data;
  let theme;
  function draw() {
    const { clientWidth: width, clientHeight: height } = container;
    root.render(
      data && width && height
        ? createElement(
            ThemeContext.Provider,
            { value: theme },
            createElement(TableNG, { data, width, height, tableRefreshEnabled: true })
          )
        : null
    );
  }
  const observer = new ResizeObserver(draw);
  observer.observe(container);
  return {
    destroy() {
      observer.disconnect();
      root.unmount();
    },
    clear() {
      data = undefined;
      draw();
    },
    update(rows, mode) {
      const base = getThemeById(`visual_refresh_${mode}`);
      theme = { ...base, flags: { ...base.flags, visualDesignRefresh: true } };
      const field = (name, type, index, config) => ({ name, type, values: rows.map((row) => row[index]), config });
      [data] = applyFieldOverrides({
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
      draw();
    },
  };
}
