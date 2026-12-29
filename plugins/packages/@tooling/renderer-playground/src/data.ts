type Range = { from: number; to: number };
interface Frame {
  schema: { refId?: string; fields: Array<{ name: string; type?: string }> };
  data: { values: unknown[][] };
}
export interface Snapshot {
  range: Range;
  capturedAt: number;
  results: Record<string, { status?: number; frames?: Frame[] }>;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSnapshot(input: unknown): input is Snapshot {
  return (
    object(input) &&
    object(input.range) &&
    Number.isFinite(input.range.from) &&
    Number.isFinite(input.range.to) &&
    Number.isFinite(input.capturedAt) &&
    object(input.results) &&
    Object.values(input.results).every(
      (result) =>
        object(result) &&
        (result.frames === undefined || (Array.isArray(result.frames) && result.frames.every(isFrame)))
    )
  );
}

function isFrame(value: unknown): value is Frame {
  return (
    object(value) &&
    object(value.schema) &&
    Array.isArray(value.schema.fields) &&
    object(value.data) &&
    Array.isArray(value.data.values) &&
    (value.schema.refId === undefined || typeof value.schema.refId === 'string') &&
    value.schema.fields.every((field) => object(field) && typeof field.name === 'string') &&
    value.data.values.every(Array.isArray)
  );
}

// Inspect → JSON → DataFrame JSON (from Query) exports an array without a dashboard range.
export function readData(input: unknown, fallbackRange?: Range): Snapshot {
  if (isSnapshot(input)) return input;
  const frames: unknown[] = Array.isArray(input) ? input : [input];
  const results: Snapshot['results'] = Object.create(null);
  let from = Infinity;
  let to = -Infinity;
  for (const [index, frame] of frames.entries()) {
    if (!isFrame(frame)) {
      throw Error('Paste DataFrame JSON (from Query) or a snapshot with range, capturedAt and results.');
    }
    const { fields } = frame.schema;
    const { values } = frame.data;
    if (fields.length !== values.length || !values.every((v) => v.length === values[0].length)) {
      throw Error(`Frame ${index + 1} needs one equal-length column per field.`);
    }
    for (const [column, field] of fields.entries()) {
      if (field.type === 'time') {
        for (const time of values[column]) {
          if (typeof time === 'number' && Number.isFinite(time)) {
            from = Math.min(from, time);
            to = Math.max(to, time);
          }
        }
      }
    }
    const refId = frame.schema.refId || 'A';
    results[refId] ??= { status: 200, frames: [] };
    results[refId].frames!.push(frame);
  }
  if (from === to) {
    from -= 30000;
    to += 30000;
  }
  const range = from < to ? { from, to } : fallbackRange;
  if (!range) throw Error('Supply a time range for untimed data.');
  return { range, capturedAt: Date.now(), results };
}
