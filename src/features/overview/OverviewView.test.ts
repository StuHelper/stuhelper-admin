// @vitest-environment happy-dom
import { VueQueryPlugin } from '@tanstack/vue-query';
import { createApp, h, ref } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createAdminQueryClient } from '#/app/queryClient';
import { hostFetchKey } from '#/shared/api/transport';
import { createSessionStore, sessionKey } from '#/shared/session';
import { createShellState, shellStateKey } from '#/shared/shell-state';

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

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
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

describe('OverviewView community pending card', () => {
  it('uses a distinct icon for pending_community and links to community_post moderation queue', async () => {
    const fetcher: typeof fetch = async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/v1/auth/session') return Response.json(sessionPayload);
      if (url.pathname === '/api/v1/admin/overview') {
        return Response.json({
          generated_at: '2026-12-12T00:00:00Z',
          pending_reviews: 4,
          pending_community: 3,
          degraded_modules: [],
        });
      }
      return Response.json({ code: 'not_found' }, { status: 404 });
    };
    vi.stubGlobal('fetch', fetcher);

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: OverviewView },
        { path: '/moderation/queue', component: { render: () => null } },
      ],
    });
    await router.push('/?school=buaa');
    await router.isReady();

    const store = createSessionStore(fetcher);
    await store.reload();

    const root = document.createElement('div');
    document.body.append(root);
    const app = createApp({ render: () => h(RouterView) });
    app.use(router);
    app.use(VueQueryPlugin, { queryClient: createAdminQueryClient() });
    app.provide(hostFetchKey, fetcher);
    app.provide(shellStateKey, createShellState());
    app.provide(sessionKey, store);
    app.mount(root);
    cleanups.push(() => {
      app.unmount();
      root.remove();
    });

    await vi.waitFor(() => {
      expect(root.textContent).toContain('page.overview.todo.community');
    });

    const links = [...root.querySelectorAll<HTMLAnchorElement>('[data-testid="overview-todo-grid"] a')];
    const moderationLink = links.find((a) => a.textContent?.includes('page.overview.todo.moderation'));
    const communityLink = links.find((a) => a.textContent?.includes('page.overview.todo.community'));

    expect(moderationLink?.getAttribute('href')).toBe('/moderation/queue?state=waiting&school=buaa');
    expect(communityLink?.getAttribute('href')).toBe(
      '/moderation/queue?state=waiting&type=community_post&school=buaa',
    );

    const moderationIconHtml = moderationLink?.querySelector('svg')?.innerHTML ?? '';
    const communityIconHtml = communityLink?.querySelector('svg')?.innerHTML ?? '';
    expect(moderationIconHtml).not.toBe('');
    expect(communityIconHtml).not.toBe('');
    expect(communityIconHtml).not.toBe(moderationIconHtml);
  });
});
