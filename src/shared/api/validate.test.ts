import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { ApiError } from './errors';
import {
  hasUniqueItems,
  isBase64,
  isCalendarDate,
  isDateTime,
  isUri,
  isUuid,
  parseSchema,
  parseWith,
  stringList,
} from './validate';

describe('Valibot API validators', () => {
  it('validates date, date-time, uuid, base64, uri, and uniqueItems formats', () => {
    expect(isCalendarDate('2026-12-09')).toBe(true);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isDateTime('2026-12-09T12:00:00Z')).toBe(true);
    expect(isDateTime('2026-12-09 12:00:00')).toBe(false);
    expect(isUuid('0195a3d1-1234-7000-8000-000000000001')).toBe(true);
    expect(isUuid('not-a-uuid')).toBe(false);
    expect(isBase64('SGVsbG8=')).toBe(true);
    expect(isBase64('!!!')).toBe(false);
    expect(isUri('https://stuhelper.com/admin')).toBe(true);
    expect(isUri('not a uri')).toBe(false);
    expect(hasUniqueItems([{ a: 1, b: 2 }, { b: 2, a: 1 }])).toBe(false);
    expect(hasUniqueItems([{ a: 1 }, { a: 2 }])).toBe(true);
  });

  it('throws ApiError("incompatible") on validation mismatch and respects list bounds', () => {
    const parser = parseWith<{ id: string }>(v.object({ id: v.string() }));
    expect(parser({ id: 'ok' })).toEqual({ id: 'ok' });
    expect(() => parser({ id: 123 })).toThrowError(ApiError);

    const schemas = { Item: v.object({ id: v.string() }) };
    const parseList = parseSchema<Array<{ id: string }>>(schemas, 'Item', true, { maxItems: 2 });
    expect(parseList([{ id: '1' }, { id: '2' }])).toHaveLength(2);
    expect(() => parseList([{ id: '1' }, { id: '2' }, { id: '3' }])).toThrowError(ApiError);
    expect(stringList(['a', 'b'])).toEqual(['a', 'b']);
  });
});
