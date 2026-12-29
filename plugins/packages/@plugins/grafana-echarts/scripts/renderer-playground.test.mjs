import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv/dist/2020.js';
import schema from '@grafana/viz-contract/schemas/viz-spec.schema.json' with { type: 'json' };
import { cases, config, live, snapshot } from './renderer-playground/examples.mjs';

test('every offline playground example produces a v1 renderer input', () => {
  const validate = new Ajv({ strict: false, validateFormats: false }).compile(schema);
  for (let i = 0; i < live; i++) {
    const draft = config(i);
    assert.deepEqual(Object.keys(draft).sort(), ['panel', 'specVersion']);
    const data = snapshot(i);
    assert.ok(validate({ ...draft, data, theme: 'dark' }), cases[i][0] + JSON.stringify(validate.errors));
    for (const frame of data.results.A.frames) {
      const { values } = frame.data;
      assert.equal(values.length, frame.schema.fields.length);
      assert.ok(
        values.every((column) => column.length === values[0].length),
        cases[i][0]
      );
    }
  }
});
