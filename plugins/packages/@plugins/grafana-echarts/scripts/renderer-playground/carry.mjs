// Try whole groups first so settings that require each other stay together.
function compatible(value, accepts) {
  if (accepts(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    const items = value
      .map((item) => compatible(item, (entry) => accepts([entry])))
      .filter((item) => item !== undefined);
    return items.length && accepts(items) ? items : undefined;
  }
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  const result = {};
  // A field override needs its selector before any of its settings can validate.
  if (Object.hasOwn(value, 'field')) {
    result.field = value.field;
  }
  for (const [key, child] of Object.entries(value)) {
    const kept = compatible(child, (entry) => accepts({ ...result, [key]: entry }));
    if (kept !== undefined) {
      result[key] = kept;
    }
  }
  return Object.keys(result).length && accepts(result) ? result : undefined;
}

export function carrySettings(source, destination, resolvePanel) {
  const { vizType, ...settings } = source;
  const accepts = (candidate) => {
    try {
      resolvePanel({ ...destination, ...candidate });
      return true;
    } catch (error) {
      if (!(error instanceof TypeError)) {
        throw error;
      }
      return false;
    }
  };
  return { ...destination, ...compatible(settings, accepts) };
}
