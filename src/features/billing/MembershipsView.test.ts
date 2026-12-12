// @vitest-environment happy-dom
import { createApp, h, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';

import { VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAdminQueryClient } from '#/app/queryClient';
import { createSessionStore, sessionKey } from '#/shared/session';

import type { MembershipPlan } from './api';

import MembershipsView from './MembershipsView.vue';

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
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

vi.mock('#/shared/format', async () => {
  const { createFormatters } = await import('#/locales/formatting');
  const fmt = createFormatters('en-US', 'Asia/Shanghai');
  return { useFormat: () => ref(fmt) };
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const fn of cleanups.splice(0)) fn();
  vi.restoreAllMocks();
});

describe('MembershipsView coverage preservation on plan creation', () => {
  it('keeps existing plan coverage visible without refetching unchanged plans when saving a new plan', async () => {
    const plans: MembershipPlan[] = [
      { id: 'plan-a', name: 'Plan A', valid_seconds: 30 * 86_400, enabled: true, points: 100, ivory_minor: null, version: 1 },
      { id: 'plan-b', name: 'Plan B', valid_seconds: 60 * 86_400, enabled: true, points: 200, ivory_minor: null, version: 1 },
    ];
    const coverageCalls: string[] = [];
    let saves = 0;

    const fetcher: typeof fetch = vi.fn(async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.endsWith('/api/v1/auth/session')) {
        return new Response(
          JSON.stringify({
            administrator: true,
            authenticated: true,
            content_school_id: 'school-1',
            csrf_token: 'a'.repeat(43),
            expires_at: '2030-01-01T00:00:00Z',
            phone_bound: false,
            profile: { id: 'admin-1', revision: 1, nickname: 'Admin', role: 'administrator' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('/api/v1/billing/admin/membership-plans') && method === 'GET') {
        return new Response(JSON.stringify({ items: plans, next: '' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('/api/v1/billing/admin/membership-plans/') && method === 'PUT') {
        saves++;
        const body = JSON.parse(String(init?.body ?? '{}')) as MembershipPlan;
        const saved: MembershipPlan = { ...body, version: body.version + 1 };
        plans.push(saved);
        return new Response(JSON.stringify(saved), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const covMatch = /\/api\/v1\/resources\/coverage\/([^/?]+)/.exec(url);
      if (covMatch && method === 'GET') {
        const planId = decodeURIComponent(covMatch[1]!);
        coverageCalls.push(planId);
        return new Response(
          JSON.stringify({ plan_id: planId, revision: 1, rules: [{ school_id: 'school-1' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ items: [], next_cursor: '' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    vi.stubGlobal('fetch', fetcher);
    const queryClient = createAdminQueryClient();
    const session = createSessionStore(fetcher);
    await session.reload();

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/billing/memberships', component: MembershipsView }],
    });
    await router.push('/billing/memberships');
    await router.isReady();

    const root = document.createElement('div');
    document.body.append(root);
    const app = createApp({ render: () => h(RouterView) });
    app.use(router);
    app.use(VueQueryPlugin, { queryClient });
    app.provide(sessionKey, session);
    app.mount(root);
    cleanups.push(() => {
      app.unmount();
      root.remove();
    });

    await vi.waitFor(() => {
      expect(coverageCalls).toEqual(['plan-a', 'plan-b']);
      expect(root.textContent).toContain('Plan A');
      expect(root.textContent).toContain('Plan B');
    });

    const newBtn = [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('page.billing.memberships.new'),
    );
    expect(newBtn).toBeTruthy();
    newBtn!.click();
    await vi.waitFor(() => expect(document.querySelector('#plan-name')).toBeTruthy());

    const nameInput = document.querySelector<HTMLInputElement>('#plan-name')!;
    nameInput.value = 'Plan C';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    const pointsInput = document.querySelector<HTMLInputElement>('#plan-points')!;
    pointsInput.value = '300';
    pointsInput.dispatchEvent(new Event('input', { bubbles: true }));
    await nextTick();

    const saveBtn = [...document.querySelectorAll<HTMLButtonElement>('.ant-drawer button')].find((b) =>
      b.textContent?.includes('page.common.save'),
    );
    expect(saveBtn).toBeTruthy();
    saveBtn!.click();

    await vi.waitFor(() => {
      expect(saves).toBe(1);
      expect(root.textContent).toContain('Plan C');
    });
    await nextTick();

    expect(coverageCalls).toEqual(['plan-a', 'plan-b']);
    expect(root.textContent).toContain('page.billing.memberships.ruleCount');
  });
});
