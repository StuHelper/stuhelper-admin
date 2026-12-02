import { validate } from 'vee-validate';
import { expect, test } from 'vitest';
import { z } from 'zod';

import { getRuleInitialValue, isRuleRequired, toTypedSchema } from './helper';

test('field validation sends transformed values and rejects a failed rule', async () => {
  const schema = toTypedSchema(z.string().trim().min(2, 'Minimum two characters'));
  await expect(validate(' Alice ', schema)).resolves.toMatchObject({
    errors: [],
    valid: true,
    value: 'Alice',
  });
  await expect(validate(' A ', schema)).resolves.toMatchObject({
    errors: ['Minimum two characters'],
    valid: false,
  });
});

test('field initialization preserves explicit defaults and nested inputs', () => {
  const schema = z.object({
    name: z.string(),
    threshold: z.number().default(7),
    nested: z.object({ enabled: z.boolean(), optional: z.string().optional() }),
    labels: z.array(z.string()),
  });
  expect(getRuleInitialValue(schema)).toEqual({
    name: '',
    threshold: 7,
    nested: { enabled: false },
    labels: [],
  });
  expect(getRuleInitialValue(z.string().default('scheduled').optional())).toBe('scheduled');
  expect(isRuleRequired(z.string())).toBe(true);
  expect(isRuleRequired(z.string().optional())).toBe(false);
});
