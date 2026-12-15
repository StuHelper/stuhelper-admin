// @vitest-environment happy-dom
import { VueQueryPlugin } from '@tanstack/vue-query';
import { createApp, h, ref } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';

import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createAdminQueryClient } from '#/app/queryClient';
import { createSessionStore, sessionKey } from '#/shared/session';
import { createShellState, shellStateKey } from '#/shared/shell-state';

import type { AdminOverview } from './api';
import OverviewView from './OverviewView.vue';

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return {
    ...actual,
    useI18n: () => ({
      locale: ref('zh-CN'),
      t: (key: string) => key,
      te: () => true,
    }),
  };
});

vi.mock('#/shared/format', async () => {
  const { createFormatters } = await import('#/locales/formatting');
  const fmt = createFormatters('zh-CN', 'Asia/Shanghai');
  return { useFormat: () => fmt };
});

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterAll(() => server.close());

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  server.resetHandlers();
  vi.restoreAllMocks();
});

const sessionPayload = {
  administrator: true,
  authenticated: true,
  content_school_id: 'buaa',
  csrf_token: 'a'.repeat(43),
  expires_at: '2030-01-01T00:00:00Z',
  phone_bound: false,
  profile: {
    bio: '',
    group_card_consent: {
      department: false,
      gender: false,
      grade: false,
      name: false,
      nickname: false,
      school: false,
      student_id: false,
    },
    id: '00000000-0000-4000-8000-000000000001',
    nickname: 'Admin',
    nickname_required: false,
    revision: 1,
    visibility: {
      badge: true,
      department: true,
      grade: false,
      resources: true,
      reviews: true,
      school: true,
    },
  },
};

async function mountOverview(counts: Partial<AdminOverview>, url = '/?school=buaa') {
  server.use(
    http.get('/api/v1/auth/session', () => HttpResponse.json(sessionPayload)),
    http.get('/api/v1/admin/overview', () =>
      HttpResponse.json({
        generated_at: '2026-12-12T00:00:00Z',
        degraded_modules: [],
        ...counts,
      }),
    ),
  );

  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: OverviewView },
      ...[
        '/moderation/queue', '/catalog/teacher-sites/matching', '/catalog/teacher-sites/requests',
        '/system/closures', '/verification', '/verification/teachers',
      ].map((path) => ({ path, component: { render: () => null } })),
    ],
  });
  await router.push(url);
  await router.isReady();

  const store = createSessionStore(fetch);
  await store.reload();

  const root = document.createElement('div');
  document.body.append(root);
  const app = createApp({ render: () => h(RouterView) });
  app.use(router);
  app.use(VueQueryPlugin, { queryClient: createAdminQueryClient() });
  app.provide(shellStateKey, createShellState());
  app.provide(sessionKey, store);
  app.mount(root);
  cleanups.push(() => {
    app.unmount();
    root.remove();
  });

  const selector = '[data-testid="overview-todo-grid"] a';
  await vi.waitFor(() => expect(root.querySelector(selector)).not.toBeNull());
  const links = [...root.querySelectorAll<HTMLAnchorElement>(selector)];
  function card(key: string) {
    return links.find((link) => link.querySelector('span')?.textContent === `page.overview.todo.${key}`);
  }
  function expectCard(key: string, count: number, href: string) {
    expect(card(key)?.querySelector('p')?.textContent).toBe(String(count));
    expect(card(key)?.getAttribute('href')).toBe(href);
  }
  return { card, expectCard, links, router };
}

describe('OverviewView pending queues', () => {
  it('links pending_community to the combined waiting queue with a distinct icon', async () => {
    const { card, expectCard, router } = await mountOverview({ pending_reviews: 4, pending_community: 3 });
    expectCard('moderation', 4, '/moderation/queue?state=waiting&school=buaa');
    expectCard('community', 3, '/moderation/queue?state=waiting&type=community&school=buaa');
    const moderationLink = card('moderation');
    const communityLink = card('community');
    const moderationIconHtml = moderationLink?.querySelector('svg')?.innerHTML ?? '';
    const communityIconHtml = communityLink?.querySelector('svg')?.innerHTML ?? '';
    expect(moderationIconHtml).not.toBe('');
    expect(communityIconHtml).not.toBe('');
    expect(communityIconHtml).not.toBe(moderationIconHtml);

    communityLink!.click();
    await vi.waitFor(() => expect(router.currentRoute.value.path).toBe('/moderation/queue'));
    expect(router.currentRoute.value.query).toEqual({ state: 'waiting', type: 'community', school: 'buaa' });
  });

  it('shows each authorized profile, homepage and actionable deletion queue', async () => {
    const { expectCard, links } = await mountOverview({
      pending_avatars: 0,
      pending_nicknames: 2,
      pending_teacher_homepage_matches: 3,
      pending_teacher_homepage_requests: 4,
      pending_teacher_homepage_complaints: 5,
      pending_account_deletions: 6,
    });
    expect(links).toHaveLength(6);
    expectCard('avatars', 0, '/moderation/queue?tab=avatars&school=buaa');
    expectCard('nicknames', 2, '/moderation/queue?tab=nicknames&school=buaa');
    expectCard('teacherHomepageMatches', 3, '/catalog/teacher-sites/matching?school=buaa');
    expectCard('teacherHomepageRequests', 4, '/catalog/teacher-sites/requests?school=buaa');
    expectCard('teacherHomepageComplaints', 5, '/moderation/queue?state=waiting&type=teacher_homepage&school=buaa');
    expectCard('accountDeletions', 6, '/system/closures?actionable=1');
  });

  it('replaces the aggregate with separate student and teacher verification queues', async () => {
    const { expectCard, card, links } = await mountOverview({
      pending_verifications: 7,
      pending_student_verifications: 4,
      pending_teacher_verifications: 3,
    });
    expect(links).toHaveLength(2);
    expectCard('studentVerification', 4, '/verification?school=buaa');
    expectCard('teacherVerification', 3, '/verification/teachers?school=buaa');
    expect(card('verification')).toBeUndefined();
  });

  it.each([
    ['pending_student_verifications', 'studentVerification', '/verification'],
    ['pending_teacher_verifications', 'teacherVerification', '/verification/teachers'],
  ])('shows only %s when the other split count is missing, including zero', async (field, key, path) => {
    const { expectCard, links } = await mountOverview({ pending_verifications: 9, [field]: 0 }, '/');
    expect(links).toHaveLength(1);
    expectCard(key, 0, path);
  });

  it('keeps the original verification link when both split counts are absent', async () => {
    const { expectCard, links } = await mountOverview({ pending_verifications: 7 });
    expect(links).toHaveLength(1);
    expectCard('verification', 7, '/verification?school=buaa');
  });
});
