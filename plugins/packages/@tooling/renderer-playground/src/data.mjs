// Inspect → JSON → DataFrame JSON (from Query) exports an array without a dashboard range.
export function readData(input, fallbackRange) {
  if (
    Number.isFinite(input?.range?.from) &&
    Number.isFinite(input.range.to) &&
    Number.isFinite(input.capturedAt) &&
    input.results && typeof input.results === 'object' && !Array.isArray(input.results)
  ) {
    return input;
  }

  const frames = Array.isArray(input) ? input : [input];
  const results = Object.create(null);
  let from = Infinity;
  let to = -Infinity;
  for (const [index, frame] of frames.entries()) {
    const fields = frame?.schema?.fields;
    const values = frame?.data?.values;
    if (!Array.isArray(fields) || !Array.isArray(values)) {
      throw Error('Paste DataFrame JSON (from Query) or a snapshot with range, capturedAt and results.');
    }
    if (fields.length !== values.length || !values.every((v) => Array.isArray(v) && v.length === values[0].length)) {
      throw Error(`Frame ${index + 1} needs one equal-length column per field.`);
    }
    for (const [column, field] of fields.entries()) {
      if (typeof field?.name !== 'string') {
        throw Error(`Frame ${index + 1}, field ${column + 1} needs a name.`);
      }
      if (field.type === 'time') {
        for (const time of values[column]) {
          if (Number.isFinite(time)) {
            from = Math.min(from, time);
            to = Math.max(to, time);
          }
        }
      }
    }
    const refId = frame.schema.refId || 'A';
    results[refId] ??= { status: 200, frames: [] };
    results[refId].frames.push(frame);
  }
  if (from === to) {
    from -= 30000;
    to += 30000;
  }
  return { range: from < to ? { from, to } : fallbackRange, capturedAt: Date.now(), results };
}
