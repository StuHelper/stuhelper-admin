import { afterEach, expect, it, vi } from 'vitest';
import { checkNumber, fillNumber, mountForm } from '../../../tests/support/form-page';
import ConfigView from '#/features/billing/ConfigView.vue';
import AccountView from '#/features/billing/AccountView.vue';
import MembershipsView from '#/features/billing/MembershipsView.vue';
import AppsView from '#/features/open-platform/AppsView.vue';
import CategoriesView from '#/features/resources/CategoriesView.vue';
import { createAccountJumpStore, fromIssuerSubject } from '#/shared/account-jump';
import messages from '#/locales/zh-CN.json';

const created = '2026-01-01T00:00:00Z';
const unsafe = Number.MAX_SAFE_INTEGER + 1;
let dispose: () => void;
afterEach(() => dispose?.());

async function open(...args: Parameters<typeof mountForm>) {
  const mounted = await mountForm(...args);
  dispose = mounted.dispose;
  return mounted.root;
}

async function press(root: HTMLElement, label: string) {
  const button = () => [...root.querySelectorAll('button')].find(el => el.textContent?.replace(/\s/g, '') === label);
  await vi.waitFor(() => expect(button(), label).toBeTruthy());
  button()!.click();
}

async function check(selector: string, valid: number, invalid: number[], optional = false) {
  await vi.waitFor(() => expect(document.querySelector(selector), selector).toBeTruthy());
  await checkNumber(document.querySelector<HTMLInputElement>(selector)!, valid, invalid, optional);
}

it.each(['rules', 'offers'])('checks the numeric controls in billing %s', async kind => {
  const item = {
    id: 'setting', enabled: true, version: 3, points: 200, valid_seconds: 0,
    ...(kind === 'offers' ? { amount_minor: 150 } : { effective_at: created, period_seconds: 86400, limit: 2, object_scoped: false }),
  };
  const root = await open(ConfigView, async path => Response.json({ items: String(path).includes('/' + kind) ? [item] : [], next: '' }));
  await press(root, messages.page.common.edit);
  await check('#billing-config-points', 1, [0, 0.5, unsafe]);
  await check('#billing-config-valid', 3652, [-1, 0.5, 3653]);
  if (kind === 'offers') await check('#billing-config-price', 0.01, [0, -1, 0.001]);
  if (kind === 'rules') {
    await check('#billing-config-limit', 1, [0, 1.5, unsafe]);
    await check('#billing-config-period', 3652, [0, 1.5, 3653]);
  }
});

it('checks membership days and optional point pricing', async () => {
  await open(MembershipsView, async path => {
    if (String(path).includes('/coverage/')) return Response.json({ plan_id: 'plan', revision: 1, rules: [] });
    return Response.json({ items: [{ id: 'plan', name: 'Plan', points: 5, ivory_minor: 150, valid_seconds: 86400, enabled: true, version: 1 }], next: '' });
  }, {}, '/?plan=plan');
  await check('#plan-days', 3652, [0, 1.5, 3653]);
  await check('#plan-points', 1, [0, 1.5, unsafe], true);
  await check('#plan-ivory', 0.01, [0, -1, 0.001], true);
});

it.each(['points', 'ivory'])('limits %s refunds to the fulfilled membership order amount', async account => {
  const target = { issuer: 'https://id.example.invalid', subject: 'test-user' };
  const jump = createAccountJumpStore();
  jump.prepare('billing', { ...fromIssuerSubject(target.issuer, target.subject), nickname: 'Tester' });
  const order = {
    allocations: [], account, id: 'membership', kind: 'membership', amount_minor: 40, channel: '', created_at: created,
    failure_code: '', original_amount_minor: 0, original_points: 0, points: 0, reason: '', receipt_reference: '', reference: '', state: 'fulfilled',
  };
  const root = await open(AccountView, async () => Response.json({
    ledger: { items: [], next: '' }, orders: { items: [order], next: '' }, rewards: { items: [], next: '' }, target,
    wallet: { debt_points: 0, expiring_points: 0, expiring_soon_points: 0, frozen: false, frozen_ivory_minor: 0, ivory_minor: 0, permanent_points: 0, points: 0 },
  }), {}, '/', jump);
  await press(root, messages.page.billing.accounts.refundCommerce);
  if (account === 'points') await check('#commerce-refund-points', 1, [0, 1.5, 41]);
  else await check('#commerce-refund-ivory', 0.01, [0, 0.001, 0.41]);
});

it('checks application grant, token lifetime and daily quota before approval', async () => {
  const root = await open(AppsView, async () => Response.json({ items: [{
    active_grants: 0, approved_scopes: [], client_type: 'confidential', created_at: created, credential_revision: 0, id: 'app',
    name: 'Test', owner: 'owner', policy: { grant_seconds: 3600, token_seconds: 120, daily_quota: 500 },
    purpose: 'Test', redirect_uris: ['https://example.invalid/cb'], requested_scopes: ['profile'], revision: 1,
    state: 'pending', updated_at: created,
  }] }));
  await press(root, messages.page.openPlatform.review);
  await check('#open-platform-grant', 31536000, [59, 120.5, 31536001]);
  await check('#open-platform-token', 3600, [59, 60.5, 3601]);
  await check('#open-platform-quota', 1000000, [0, 1.5, 1000001]);
});

it('checks resource order, signed ranges, inverted intervals and maximum text length', async () => {
  const names = { 'zh-CN': 'Test' };
  const field = { names, required: false, filterable: true, groupable: false };
  await open(CategoriesView, async () => Response.json({ items: [{
    id: 'category', names, order: 5, enabled: true, revision: 1, group_by: '',
    fields: [
      { ...field, key: 'num', kind: 'integer', min: -2, max: 10 },
      { ...field, key: 'text', kind: 'text', max_length: 30 },
    ],
  }], next_cursor: '' }), {}, '/?category=category');
  await check('#categoriesview-field-2', 10000, [-1, 0.5, 10001]);
  const fields = document.querySelectorAll<HTMLInputElement>('.ant-drawer input[role=spinbutton]');
  expect(fields).toHaveLength(4);
  await checkNumber(fields[1]!, -1000000000, [-1000000001, -0.5, 11]);
  await checkNumber(fields[2]!, 1000000000, [-3, 1.5, 1000000001]);
  await checkNumber(fields[3]!, 1000, [0, 1.5, 1001]);
});

it('validates every channel amount and rejects duplicate denominations', async () => {
  const root = await open(ConfigView, async path => Response.json({
    items: String(path).includes('/channels') ? [{ id: 'test', enabled: true, amounts_minor: [500, 1500], original_refunds: true }] : [], next: '',
  }));
  await press(root, messages.page.common.edit);
  await check('#billing-config-amounts', 0.01, [0, -1, 0.001]);
  const amounts = document.querySelector<HTMLInputElement>('#billing-config-amounts')!;
  for (const raw of ['1, 2, -3', '1, 1.00', '1, 2.001']) {
    await fillNumber(amounts, raw);
    expect(amounts.getAttribute('aria-invalid')).toBe('true');
    expect(amounts.closest('form')!.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
  }
});

it.each(['membership-plans', 'offers', 'rules'])('preserves sub-day billing durations on a price-only edit in %s', async kind => {
  const writes: unknown[] = [];
  const item = {
    id: 'setting', enabled: true, version: 2, points: 20, valid_seconds: 129601,
    ...(kind === 'offers' ? { amount_minor: 150 } : kind === 'rules'
      ? { effective_at: created, period_seconds: 3599, limit: 2, object_scoped: false }
      : { name: 'Test' }),
  };
  const plan = kind === 'membership-plans';
  const root = await open(plan ? MembershipsView : ConfigView, async (path, init) => {
    if (String(path).includes('/coverage/')) return Response.json({ plan_id: 'setting', revision: 1, rules: [] });
    if (init?.method === 'POST' || init?.method === 'PUT') {
      writes.push(JSON.parse(String(init.body)));
      return Response.json({ ...item, points: 30, version: 3 });
    }
    return Response.json({ items: String(path).includes('/' + kind) ? [item] : [], next: '' });
  });
  await press(root, messages.page.common.edit);
  const duration = plan ? '#plan-days' : '#billing-config-valid';
  await vi.waitFor(() => expect(document.querySelector<HTMLInputElement>(duration)?.value).toBe('129601'));
  await check(duration, 315576000, [plan ? 0 : -1, 1.5, 315576001]);
  if (kind === 'rules') {
    expect(document.querySelector<HTMLInputElement>('#billing-config-period')?.value).toBe('3599');
    await check('#billing-config-period', 315576000, [0, 1.5, 315576001]);
  }
  const input = document.querySelector<HTMLInputElement>(plan ? '#plan-points' : '#billing-config-points')!;
  await fillNumber(input, '30');
  input.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(writes).toEqual([expect.objectContaining({
    points: 30, valid_seconds: 129601, ...(kind === 'rules' && { period_seconds: 3599 }),
  })]));
});
