import { expect } from 'vitest';
import { h, nextTick, ref, type Component } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { accountJumpKey, createAccountJumpStore } from '#/shared/account-jump';
import { campusKey } from '#/features/academic/campus';
import messages from '#/locales/zh-CN.json';
import { hostFetchKey } from '#/shared/api/transport';
import { capabilitiesKey, createCapabilities } from '#/shared/capabilities';
import { createNavigation, navigationKey } from '#/shared/navigation';
import { createSessionStore, sessionKey } from '#/shared/session';
import { createQueryApp } from './query-app';

export async function mountForm(component: Component, fetcher: typeof fetch, props: Record<string, unknown> = {}, url = '/', jump = createAccountJumpStore()) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component, props },
      { path: '/:pathMatch(.*)*', name: 'OpenPlatformOverdue', component: { render: () => null } },
    ],
  });
  await router.push(url);
  const app = createQueryApp({ render: () => h(RouterView) });
  const session = createSessionStore(async () => Response.json({
    administrator: true, authenticated: true, content_school_id: 'school', csrf_token: 'a'.repeat(43),
    expires_at: '2030-01-01T00:00:00Z', phone_bound: false,
    profile: {
      bio: '', id: '00000000-0000-4000-8000-000000000001', nickname: 'Admin', nickname_required: false, revision: 1,
      group_card_consent: { department: false, gender: false, grade: false, name: false, nickname: false, school: false, student_id: false },
      visibility: { badge: true, department: true, grade: false, resources: true, reviews: true, school: true },
    },
  }));
  await session.reload();
  expect(session.state.value).toBe('member');
  app.use(router);
  app.use(createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': messages } }));
  app.provide(sessionKey, session);
  app.provide(hostFetchKey, fetcher);
  app.provide(campusKey, { id: ref('school'), status: ref('ready' as const), failure: ref(''), load: async () => {} });
  app.provide(accountJumpKey, jump);
  app.provide(capabilitiesKey, { ...createCapabilities(fetcher), status: ref('ready' as const), has: name => name !== 'billing.ledger-only' });
  app.provide(navigationKey, { ...createNavigation(fetcher), canShow: () => true });
  const root = document.body.appendChild(document.createElement('div'));
  app.mount(root);
  return { root, router, dispose: () => { app.unmount(); root.remove(); } };
}

export async function fillNumber(input: HTMLInputElement, value: string) {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
  input.blur();
  await nextTick();
  expect(input.value, input.id).toBe(value);
}

export async function checkNumber(input: HTMLInputElement, valid: number, invalid: number[], optional = false) {
  const initial = input.value;
  const button = input.closest('form')?.querySelector<HTMLButtonElement>('button[type=submit]');
  for (const value of [...(optional ? [] : ['']), ...invalid.map(String)]) {
    await fillNumber(input, value);
    expect(input.getAttribute('aria-invalid'), input.id + '=' + value).toBe('true');
    if (button) expect(button.disabled, input.id + '=' + value).toBe(true);
  }
  if (optional) {
    await fillNumber(input, '');
    expect(input.getAttribute('aria-invalid'), input.id).not.toBe('true');
    if (button) expect(button.disabled, input.id).toBe(false);
  }
  await fillNumber(input, String(valid));
  expect(input.getAttribute('aria-invalid'), input.id).not.toBe('true');
  const hint = input.getAttribute('aria-describedby')?.split(' ').map(id => document.getElementById(id)?.textContent).join(' ');
  expect(hint, input.id).toContain(initial);
  expect(hint, input.id).toContain(String(valid));
  if (button) expect(button.disabled, input.id).toBe(false);
  await fillNumber(input, initial);
}
