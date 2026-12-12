// @vitest-environment happy-dom
import { createQueryApp } from '../../../tests/support/query-app';

import { afterEach, expect, it, vi } from 'vitest';

import { createSessionStore, sessionKey } from '#/shared/session';

import SessionLifetimePolicy from './SessionLifetimePolicy.vue';

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: () => {},
  onBeforeRouteUpdate: () => {},
}));

vi.mock('vue-i18n', () => ({
  useI18n: () => ({ t: (key: string) => key, te: () => true }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it('loads effective settings on demand and saves an idempotent write in human-readable units', async () => {
  const writes: Array<{ body: unknown; key: null | string }> = [];
  let reads = 0;
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if (path !== '/api/v1/admin/session-lifetime-policy') return Response.json({}, { status: 404 });
    if (init?.method === 'PUT') {
      writes.push({ body: JSON.parse(String(init.body)), key: new Headers(init.headers).get('Idempotency-Key') });
      if (writes.length === 1) throw new TypeError('the response was lost');
      return Response.json({ idle_seconds: 2_592_000, absolute_seconds: 7_776_000, audit_retention_months: 6, version: 1 });
    }
    reads++;
    return Response.json({ idle_seconds: 2_592_000, absolute_seconds: 7_776_000, audit_retention_months: 12, version: 0 });
  };
  vi.stubGlobal('fetch', fetcher);
  const root = document.createElement('div');
  document.body.append(root);
  const app = createQueryApp(SessionLifetimePolicy);
  app.provide(sessionKey, createSessionStore(fetcher));
  app.mount(root);
  const button = (key: string) =>
    [...root.querySelectorAll('button')].find((item) => item.textContent?.includes(key));
  try {
    expect(reads).toBe(0);
    button('page.sessionLifetime.configure')?.click();
    await vi.waitFor(() => {
      expect((root.querySelector('#session-idle-duration') as HTMLInputElement)?.value).toBe('30');
      expect((root.querySelector('#session-absolute-duration') as HTMLInputElement)?.value).toBe('90');
    });
    expect(reads).toBe(1);
    const retention = root.querySelector('#session-audit-retention') as HTMLInputElement;
    retention.value = '6';
    retention.dispatchEvent(new Event('input', { bubbles: true }));
    await vi.waitFor(() => expect(button('page.sessionLifetime.save')?.disabled).toBe(false));
    root.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(button('page.sessionLifetime.retry')).toBeDefined());
    button('page.sessionLifetime.retry')?.click();
    await vi.waitFor(() => expect(root.textContent).toContain('page.sessionLifetime.saved'));
    expect(writes).toHaveLength(2);
    expect(writes[0]?.key).toBeTruthy();
    expect(writes[1]).toEqual(writes[0]);
    expect(writes[0]?.body).toEqual({
      idle_seconds: 2_592_000,
      absolute_seconds: 7_776_000,
      audit_retention_months: 6,
      expected_version: 0,
    });
  } finally {
    app.unmount();
  }
});
