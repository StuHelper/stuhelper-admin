import * as v from 'valibot';

import { ApiError } from './errors';

export type Validator<T> = (value: unknown) => T;
export type SchemaMap = Record<string, v.GenericSchema>;

const dateTimeRe = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;
const uuidRe = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const byteRe = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sortedJson(_key: string, value: unknown): unknown {
  return isRecord(value)
    ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : Number(a > b))))
    : value;
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isDateTime(value: string): boolean {
  return (
    dateTimeRe.test(value) &&
    isCalendarDate(value.slice(0, 10)) &&
    Number.isFinite(Date.parse(value))
  );
}

export function isUri(value: string): boolean {
  return (
    URL.canParse(value) &&
    !/\s/u.test(value) &&
    ![...value].some((char) => (char.codePointAt(0) ?? 0) < 32)
  );
}

export function isUuid(value: string): boolean {
  return uuidRe.test(value);
}

export function isBase64(value: string): boolean {
  return byteRe.test(value);
}

export function hasUniqueItems<T extends readonly unknown[]>(items: T): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    const key = JSON.stringify(item, sortedJson);
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

export function codePointMinLength(min: number) {
  return v.check<string>((value) => [...value].length >= min);
}

export function codePointMaxLength(max: number) {
  return v.check<string>((value) => [...value].length <= max);
}

export function isValidWith(schema: v.GenericSchema, value: unknown): boolean {
  return v.safeParse(schema, value).success;
}

export function parseWith<T>(schema: v.GenericSchema): Validator<T> {
  return (value: unknown) => {
    const result = v.safeParse(schema, value);
    if (!result.success) throw new ApiError('incompatible');
    return result.output as T;
  };
}

export function parseSchema<T>(
  schemas: SchemaMap,
  name: string,
  list = false,
  options?: { maxItems?: number },
): Validator<T> {
  const target = schemas[name];
  if (!target) throw new Error(`Unknown contract schema: ${name}`);
  const shape = list
    ? v.pipe(v.array(target), v.maxLength(options?.maxItems ?? 1000))
    : target;
  return parseWith<T>(shape);
}

export const stringList: Validator<string[]> = parseWith<string[]>(
  v.pipe(v.array(v.string()), v.maxLength(1000)),
);
