export function isDraftRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function hasDraftStringFields(
  value: Record<string, unknown>,
  fields: readonly string[],
): boolean {
  return fields.every((field) => typeof value[field] === 'string');
}

export function isDraftJsonValue(value: unknown): boolean {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  ) {
    return true;
  }

  if (Array.isArray(value)) {
    return value.every(isDraftJsonValue);
  }

  return (
    isDraftRecord(value) &&
    Object.values(value).every(isDraftJsonValue)
  );
}

export function isDraftStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

export function hasNoDraftFileContents(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.every(hasNoDraftFileContents);
  }
  if (!isDraftRecord(value)) {
    return true;
  }

  return Object.entries(value).every(([key, item]) => {
    const normalizedKey = key.toLowerCase();
    return (
      normalizedKey !== 'attachments' &&
      normalizedKey !== 'dataurl' &&
      normalizedKey !== 'filecontents' &&
      hasNoDraftFileContents(item)
    );
  });
}
