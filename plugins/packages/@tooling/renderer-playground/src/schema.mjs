import { readFileSync, readdirSync } from 'node:fs';

const directory = new URL('../../../@plugins/grafana-echarts/src/spec/', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL(file, directory), 'utf8'));
const common = read('grafana-common.json');
const specs = readdirSync(directory)
  .filter((file) => file.endsWith('-panel.json'))
  .map(read);
const types = specs.map((spec) => spec.properties.type.const);

function hints(schema, document) {
  if (schema.$ref) {
    const [file, name] = schema.$ref.split('#/$defs/');
    const source = file ? common : document;
    return hints({ ...source.$defs[name], ...schema, $ref: undefined }, source);
  }
  const type = Array.isArray(schema.type) ? schema.type.find((value) => value !== 'null') : schema.type;
  return {
    type: type === 'integer' ? 'number' : type,
    description: schema.description,
    initial: schema.default,
    values: schema.enum ?? (type === 'boolean' ? [true, false] : undefined),
    items: schema.items && hints(schema.items, document),
    props:
      schema.properties &&
      Object.fromEntries(Object.entries(schema.properties).map(([key, child]) => [key, hints(child, document)])),
  };
}

export const root = {};
for (const spec of specs) {
  const panel = hints(spec, spec);
  panel.props.type = { values: types };
  panel.props.title = { type: 'string' };
  panel.props.fieldConfig.initial = { defaults: {}, overrides: [] };
  panel.props.targets = { initial: [{ refId: 'A' }], items: { props: { refId: { type: 'string' } } } };
  root[spec.properties.type.const] = { props: { specVersion: { values: [1] }, panel } };
}
