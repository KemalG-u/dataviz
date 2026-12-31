import { PanelOptionsEditorBuilder, type StandardEditorContext } from '@grafana/data';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import 'test/standardRegistries';
import { type ChartType, HIERARCHY_OPTION_BASELINES } from 'test/hierarchyOptionBaselines';
import { type PanelOptions } from 'types';

jest.mock('@grafana/i18n', () => ({ initPluginTranslations: jest.fn(), t: (key: string) => key }));

/**
 * **Each Hierarchy option has a canvas baseline, or a reason for none, for each chart type.**
 *
 * The options come from the options pane of the module. `test/hierarchyOptionBaselines.ts` has an entry for each
 * option and chart type. A new option without an entry fails here, and so does an entry that names a baseline that
 * does not exist. The names come from the snapshot files, so an entry can name one case of an `it.each` table.
 */
const SNAPSHOTS = path.join(__dirname, '../lib/components/__snapshots__');
const CHART_TYPES: ChartType[] = ['flamegraph', 'sunburst', 'treemap'];

/** Every option path of the module, each legend and tooltip path included. */
const registeredOptions = async () => {
  const { plugin } = await import('modules/hierarchy/module');
  const builder = new PanelOptionsEditorBuilder<PanelOptions>();
  plugin.getPanelOptionsSupplier()(builder, { data: [] } as StandardEditorContext<PanelOptions>);
  return [...new Set(builder.getItems().map(({ path }) => path))];
};

describe('hierarchy option baselines', () => {
  it('finds the options', async () => {
    expect((await registeredOptions()).length).toBeGreaterThan(20);
  });

  it('has an entry for each option, for each chart type', async () => {
    const entries = Object.fromEntries(
      Object.entries(HIERARCHY_OPTION_BASELINES).map(([option, types]) => [option, Object.keys(types).sort()])
    );
    const missing = (await registeredOptions()).filter(
      (option) => JSON.stringify(entries[option]) !== JSON.stringify(CHART_TYPES)
    );
    expect(missing).toEqual([]);
  });

  it('has no entry for an option that the editor does not have', async () => {
    const options = await registeredOptions();
    expect(Object.keys(HIERARCHY_OPTION_BASELINES).filter((option) => !options.includes(option))).toEqual([]);
  });

  const entries = Object.entries(HIERARCHY_OPTION_BASELINES).flatMap(([option, types]) =>
    Object.entries(types).map(([type, entry]) => [`${option} (${type})`, entry] as const)
  );

  it.each(entries.flatMap(([name, entry]) => ('existing' in entry ? [[name, ...entry.existing] as const] : [])))(
    '%s cites a canvas baseline that exists',
    (_name, file, testName) => {
      const snapshots = readFileSync(path.join(SNAPSHOTS, `${file}.snap`), 'utf8');
      expect(snapshots).toContain(`exports[\`${testName} 1\`]`);
    }
  );

  it.each(entries.flatMap(([name, entry]) => ('none' in entry ? [[name, entry.none] as const] : [])))(
    '%s gives a reason for no baseline',
    (_name, reason) => {
      expect(reason.length).toBeGreaterThan(10);
    }
  );
});
