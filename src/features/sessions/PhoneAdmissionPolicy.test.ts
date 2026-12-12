// @vitest-environment happy-dom
import { createQueryApp } from '../../../tests/support/query-app';

import { expect, it, vi } from 'vitest';

import { hostFetchKey } from '#/shared/api/transport';
import { createSessionStore, sessionKey } from '#/shared/session';

import PhoneAdmissionPolicy from './PhoneAdmissionPolicy.vue';

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: () => {},
  onBeforeRouteUpdate: () => {},
}));

vi.mock('#/shared/format', () => ({
  useFormat: () => ({ number: String }),
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, te: () => true }),
}));

it('defaults to the effective policy and retries the original authorized write', async () => {
  const limits = { reauthenticate_seconds: 600, number_interval_seconds: 60, number_hourly: 5, account_hourly: 10, global_hourly: 100 };
  const writes: Array<{ body: unknown; key: null | string }> = [];
  let reads = 0;
  const fetcher: typeof fetch = async (input, init) => {
    expect(String(input)).toBe('/api/v1/admin/phone-admission-policy');
    if (init?.method === 'PUT') {
      writes.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') });
      if (writes.length === 1) throw new TypeError('the response was lost');
      return Response.json({ effective: { ...limits, account_hourly: 8 }, deployment_limits: limits, version: 1 });
    }
    reads++;
    return Response.json({ effective: limits, deployment_limits: limits, version: 0 });
  };
  const root = document.createElement('div');
  document.body.append(root);
  const app = createQueryApp(PhoneAdmissionPolicy);
  app.provide(sessionKey, createSessionStore(fetcher));
  app.provide(hostFetchKey, fetcher);
  app.mount(root);
  const button = (key: string) =>
    [...root.querySelectorAll('button')].find((item) => item.textContent?.includes(key));
  try {
    expect(reads).toBe(0);
    button('page.phoneAdmission.open')?.click();
    await vi.waitFor(() => expect((root.querySelector('#phone-policy-account_hourly') as HTMLInputElement)?.value).toBe('10'));
    const accountInput = root.querySelector('#phone-policy-account_hourly') as HTMLInputElement;
    expect(accountInput.getAttribute('aria-valuemax')).toBe('10');
    accountInput.value = '8';
    accountInput.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(button('page.phoneAdmission.save')?.disabled).toBe(false));
    root.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(button('page.phoneAdmission.retry')).toBeDefined());
    button('page.phoneAdmission.retry')?.click();
    await vi.waitFor(() => expect(root.textContent).toContain('page.phoneAdmission.saved'));
    expect(writes).toHaveLength(2);
    expect(writes[0]?.key).toBeTruthy();
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0]?.body).toEqual({ settings: { ...limits, account_hourly: 8 }, expected_version: 0 });
  } finally {
    app.unmount();
    root.remove();
  }
});
