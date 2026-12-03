export type DraftFieldValidator = (value: unknown) => boolean;

export function matchesDraftSchema(
  value: unknown,
  schema: Record<string, DraftFieldValidator>,
): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const draft = value as Record<string, unknown>;
  const expectedKeys = Object.keys(schema);
  return (
    Object.keys(draft).length === expectedKeys.length &&
    expectedKeys.every((key) => Object.prototype.hasOwnProperty.call(draft, key) && schema[key](draft[key]))
  );
}

export const isDraftString: DraftFieldValidator = (value) => typeof value === 'string';

export const isDraftNullableNumber: DraftFieldValidator = (value) =>
  value === null || (typeof value === 'number' && Number.isFinite(value));

export function isDraftArrayOfRecords(
  fields: Record<string, DraftFieldValidator>,
): DraftFieldValidator {
  return (value: unknown): boolean =>
    Array.isArray(value) &&
    value.every((item) => matchesDraftSchema(item, fields));
}

export function isDraftRecord(
  fields: Record<string, DraftFieldValidator>,
): DraftFieldValidator {
  return (value: unknown): boolean => matchesDraftSchema(value, fields);
}

export function isDraftArrayOfStrings(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}
