import { createApp, h, ref } from 'vue';

import { afterEach, expect, it, vi } from 'vitest';

import { capabilitiesKey, createCapabilities } from '#/shared/capabilities';
import { createSessionStore, sessionKey } from '#/shared/session';

import AccountView from './AccountView.vue';

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: () => {},
  onBeforeRouteUpdate: () => {},
}));
vi.mock('@vben/locales', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@vben/locales')>();
  return {
    ...actual,
    useI18n: () => ({
      locale: ref('en-US'),
      t: (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
      te: () => true,
    }),
  };
});

const unmount: Array<() => void> = [];
afterEach(() => {
  for (const stop of unmount.splice(0)) stop();
  vi.unstubAllGlobals();
});

function setInput(input: HTMLInputElement | HTMLTextAreaElement, value: string) {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

it('shows the points debit and revokes a free membership with a reason and zero amount', async () => {
  const target = { issuer: 'https://id.example.invalid', subject: 'user-1' };
  const base = {
    allocations: [],
    amount_minor: 0,
    channel: '',
    created_at: '2026-11-01T00:00:00Z',
    failure_code: '',
    original_amount_minor: 0,
    original_points: 0,
    points: 0,
    reason: '',
    receipt_reference: '',
    reference: '',
    state: 'fulfilled',
  };
  const grant = { ...base, id: 'grant-1', kind: 'membership' };
  const unlock = { ...base, account: 'points', amount_minor: 50, id: 'unlock-1', kind: 'resource_unlock' };
  const writes: unknown[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if (path.endsWith('/accounts')) {
      return Response.json({
        ledger: { items: [], next: '' },
        orders: { items: [unlock, writes.length > 0 ? { ...grant, state: 'refunded' } : grant], next: '' },
        rewards: { items: [], next: '' },
        target,
        wallet: { debt_points: 0, expiring_points: 0, expiring_soon_points: 0, frozen: false, frozen_ivory_minor: 0, ivory_minor: 0, permanent_points: 0, points: 0 },
      });
    }
    if (path.endsWith('/commerce-refunds')) {
      writes.push(JSON.parse(String(init?.body)));
      return Response.json({ ...grant, state: 'refunded' });
    }
    return Response.json({ code: 'not_found' }, { status: 404 });
  };

  vi.stubGlobal('fetch', fetcher);
  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp(() => h(AccountView));
  app.provide(sessionKey, createSessionStore(fetcher));
  app.provide(capabilitiesKey, createCapabilities(fetcher));
  app.mount(root);
  unmount.push(() => {
    app.unmount();
    root.remove();
  });

  setInput(root.querySelector<HTMLInputElement>('#billing-issuer')!, target.issuer);
  setInput(root.querySelector<HTMLInputElement>('#billing-subject')!, target.subject);
  const lookup = root.querySelector<HTMLFormElement>('form')!;
  lookup.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(root.textContent).toContain('page.billing.kind.membership'));

  const button = (key: string, host: ParentNode = document) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent?.trim() === key);
  expect(root.textContent).toContain('page.billing.pointsAmount:{"amount":"50"}');
  expect(button('page.billing.accounts.refundCommerce', root)).toBeTruthy();
  button('page.billing.accounts.revokeMembershipGrant', root)!.click();
  await vi.waitFor(() => expect(button('page.billing.accounts.confirmGrantRevocation')?.disabled).toBe(true));
  expect(document.querySelector('#commerce-refund-points, #commerce-refund-ivory')).toBeNull();
  setInput(document.querySelector<HTMLTextAreaElement>('#commerce-refund-reason')!, 'Wrong plan');
  await vi.waitFor(() => expect(button('page.billing.accounts.confirmGrantRevocation')?.disabled).toBe(false));
  document.querySelector<HTMLFormElement>('.ant-modal form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

  await vi.waitFor(() => expect(root.textContent).toContain('page.billing.accounts.membershipGrantRevoked'));
  expect(writes).toEqual([{ amount: 0, order_id: grant.id, reason: 'Wrong plan', target }]);
  await vi.waitFor(() => expect(button('page.billing.accounts.revokeMembershipGrant', root)).toBeUndefined());
});
