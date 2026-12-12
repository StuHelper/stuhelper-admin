import { expect, it } from 'vitest';
import { Http } from '#/shared/api/http';
import { BillingAdmin } from './api';

it('reads the final billing configuration after ten empty pages and rejects cursor cycles', async () => {
  const channel = { id: 'test', enabled: false, amounts_minor: [100], original_refunds: false };
  let page = 0;
  const api = new BillingAdmin(new Http(async () => {
    page++;
    return Response.json({ items: page < 11 ? [] : [channel], next: page < 11 ? String(page) : '' });
  }));
  await expect(api.channels()).resolves.toEqual([channel]);
  let calls = 0;
  const cycle = new BillingAdmin(new Http(async () => Response.json({ items: [], next: String(++calls % 2) })));
  await expect(cycle.channels()).rejects.toMatchObject({ code: 'incompatible' });
  expect(calls).toBe(3);
});
