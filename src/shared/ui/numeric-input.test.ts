import { describe, expect, it } from 'vitest';

const views = import.meta.glob('../../{features,shared}/**/*.vue', { eager: true, import: 'default', query: '?raw' });

describe('numeric draft controls', () => {
  for (const [path, source] of Object.entries(views)) {
    const fields = String(source).match(/<InputNumber\b[^>]+/gu) ?? [];
    if (!fields.length) continue;
    it(`keeps numeric input unchanged on blur in ${path}`, () => {
      for (const field of fields) expect(field).not.toMatch(/\s:?(?:min|max|precision)=/u);
    });
  }
});
