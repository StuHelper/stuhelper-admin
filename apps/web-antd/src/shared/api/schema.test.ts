import { describe, expect, it } from 'vitest';

import { validates } from './schema';

const schemas = {
  Item: {
    type: 'object',
    required: ['id', 'count'],
    additionalProperties: false,
    properties: {
      id: { type: 'string', maxLength: 3 },
      count: { type: 'integer', minimum: 0 },
      at: { type: 'string', format: 'date-time' },
      note: { type: 'string', nullable: true },
    },
  },
};

describe('contract validation', () => {
  it('accepts a matching object', () => {
    expect(
      validates(
        { id: 'abc', count: 1, at: '2026-10-30T00:00:00+08:00', note: null },
        { $ref: '#/components/schemas/Item' },
        schemas,
      ),
    ).toBe(true);
  });
  it.each([
    ['missing field', { id: 'a' }],
    ['extra field', { id: 'a', count: 1, extra: true }],
    ['too long', { id: 'abcd', count: 1 }],
    ['negative', { id: 'a', count: -1 }],
    ['unsafe integer', { id: 'a', count: 2 ** 60 }],
    [
      'instant without offset',
      { id: 'a', count: 1, at: '2026-10-30T00:00:00' },
    ],
    ['null without nullable', { id: null, count: 1 }],
  ])('rejects %s', (_name, value) => {
    expect(
      validates(value, { $ref: '#/components/schemas/Item' }, schemas),
    ).toBe(false);
  });
  it('checks array bounds and honors explicit schema or caller maxItems above 1000 (A-02)', () => {
    expect(
      validates(
        [1, 2],
        { type: 'array', minItems: 5, items: { type: 'integer' } },
        {},
      ),
    ).toBe(false);
    const large = Array.from({ length: 1500 }, (_, i) => i);
    expect(
      validates(large, { type: 'array', items: { type: 'integer' } }, {}),
    ).toBe(false);
    expect(
      validates(
        large,
        { type: 'array', maxItems: 2000, items: { type: 'integer' } },
        {},
      ),
    ).toBe(true);
    expect(
      (validates as (...args: unknown[]) => boolean)(
        large,
        { type: 'array', items: { type: 'integer' } },
        {},
        0,
        { maxItems: 2000 },
      ),
    ).toBe(true);
  });
  it('accepts null for a nullable reference and still checks a present value', () => {
    const set = {
      Holder: {
        type: 'object',
        required: ['latest'],
        properties: { latest: { $ref: '#/components/schemas/Inner', nullable: true } },
      },
      Inner: { type: 'object', required: ['id'], properties: { id: { type: 'string' } } },
    };
    const holder = { $ref: '#/components/schemas/Holder' };
    expect(validates({ latest: null }, holder, set)).toBe(true);
    expect(validates({ latest: { id: 'run' } }, holder, set)).toBe(true);
    expect(validates({ latest: { id: 1 } }, holder, set)).toBe(false);
    expect(validates({ latest: null }, { $ref: '#/components/schemas/Inner' }, set)).toBe(false);
  });
});

describe('production provider constraints', () => {
  it('rejects duplicate teacher selections and repeated objects with reordered fields', () => {
    const unique = (items: unknown) => ({ type: 'array', items, uniqueItems: true });
    expect(validates(['t1', 't1'], unique({ type: 'string' }), {})).toBe(false);
    expect(validates([{ a: 1, b: 2 }, { b: 2, a: 1 }], unique({ type: 'object' }), {})).toBe(false);
    expect(validates([{ a: 1 }, { a: 2 }], unique({ type: 'object' }), {})).toBe(true);
  });
  it('checks negated group identifiers and conditional query bounds', () => {
    const group = { type: 'string', not: { enum: ['me', '*'] } };
    expect(validates('me', group, {})).toBe(false);
    expect(validates('group-one', group, {})).toBe(true);
    const condition = { type: 'object', not: { properties: { kind: { not: { enum: ['account'] } }, value: { minLength: 257 } } } };
    expect(validates({ kind: 'name', value: 'x'.repeat(257) }, condition, {})).toBe(false);
    expect(validates({ kind: 'account', value: 'x'.repeat(257) }, condition, {})).toBe(true);
    expect(validates({ kind: 'name', value: 'x'.repeat(256) }, condition, {})).toBe(true);
  });
  it('checks calendar dates and bounded integer formats', () => {
    expect(validates('2026-02-30', { type: 'string', format: 'date' }, {})).toBe(false);
    expect(validates('2024-02-29', { type: 'string', format: 'date' }, {})).toBe(true);
    expect(validates('2026-02-30T12:10:00Z', { type:'string', format:'date-time' }, {})).toBe(false);
    expect(validates(2 ** 31, { type:'integer', format:'int32' }, {})).toBe(false);
  });
});
