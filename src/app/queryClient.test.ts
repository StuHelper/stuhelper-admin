// @vitest-environment happy-dom
import { queryKeys } from '@stuhelper/sdk/query-keys';
import { VueQueryPlugin } from '@tanstack/vue-query';
import { computed, createApp, h, nextTick, ref } from 'vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it, vi } from 'vitest';

import ScopedCampus from '#/features/academic/ScopedCampus.vue';
import { hostFetchKey } from '#/shared/api/transport';
import { batchersKey, createAdminBatchers, queryScopeKey, type QueryScope } from '#/shared/query';
import { isSchoolScopedContextKey } from '#/shared/scope-key';
import { createAdminSdkClient, createSessionStore, sessionKey, useHttp } from '#/shared/session';
import { bindAdminQueryScope, createAdminQueryClient } from './queryClient';

describe('admin QueryClient scope isolation (CACHE-SCOPE-01)', () => {
  it('clears all cached queries on account logout or switch and clears previous school scope on school switch', () => {
    const queryClient = createAdminQueryClient();
    const principalId = ref<string | undefined>('admin-a');
    const schoolId = ref<string | undefined>('school-1');
    const stop = bindAdminQueryScope(queryClient, principalId, schoolId);

    try {
      const keySchool1 = queryKeys.admin.overview({ principalId: 'admin-a', schoolId: 'school-1' });
      const keySchool2 = queryKeys.admin.overview({ principalId: 'admin-a', schoolId: 'school-2' });
      queryClient.setQueryData(keySchool1, { pending_reviews: 5 });
      queryClient.setQueryData(keySchool2, { pending_reviews: 9 });

      // Switching school clears only the previous school scope.
      schoolId.value = 'school-2';
      expect(queryClient.getQueryData(keySchool1)).toBeUndefined();
      expect(queryClient.getQueryData(keySchool2)).toEqual({ pending_reviews: 9 });

      // Switching principal (or logging out) wipes the entire account cache atomically.
      principalId.value = 'admin-b';
      expect(queryClient.getQueryData(keySchool2)).toBeUndefined();
      expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    } finally {
      stop();
    }
  });

  it('partitions batcher pools by ScopedCampusContext effective school without coalescing across schools', async () => {
    const seenUrls: string[] = [];
    const sdk = createAdminSdkClient(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      seenUrls.push(url);
      const parsed = new URL(url, 'http://localhost');
      const ids = (parsed.searchParams.get('ids') ?? '').split(',').filter(Boolean);
      return Response.json({
        items: ids.map((id) => ({ id, kind: 'course', name: `Course ${id}` })),
      });
    });

    const rootBatchers = createAdminBatchers(() => sdk, () => ({ principalId: 'admin-a', schoolId: null }));
    const schoolABatchers = rootBatchers.forScope(() => ({ principalId: 'admin-a', schoolId: 'school-a' }));
    const schoolBBatchers = rootBatchers.forScope(() => ({ principalId: 'admin-a', schoolId: 'school-b' }));

    const [a1, a2, b1] = await Promise.all([
      schoolABatchers.catalogObjects.fetch('c1'),
      schoolABatchers.catalogObjects.fetch('c2'),
      schoolBBatchers.catalogObjects.fetch('c3'),
    ]);

    expect(a1?.name).toBe('Course c1');
    expect(a2?.name).toBe('Course c2');
    expect(b1?.name).toBe('Course c3');
    // c1 & c2 coalesce in school-a; c3 stays isolated in school-b.
    expect(seenUrls).toHaveLength(2);
    expect(seenUrls.some((u) => u.includes('ids=c1%2Cc2') || u.includes('ids=c1,c2'))).toBe(true);
    expect(seenUrls.some((u) => u.includes('ids=c3'))).toBe(true);
    rootBatchers.reset();
  });

  it('clears the initial server-default school cache on first switch away from an unscoped URL', async () => {
    const queryClient = createAdminQueryClient();
    const fetcher: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v1/auth/session')) {
        return Response.json({
          authenticated: true,
          administrator: true,
          consent_required: false,
          content_school_id: 'school-default',
          csrf_token: 'a'.repeat(43),
          phone_bound: true,
          event_retry_reader: false,
          event_retry_operator: false,
          expires_at: '2030-01-01T00:00:00Z',
          profile: {
            id: '00000000-0000-4000-8000-000000000001',
            nickname: 'Admin',
            nickname_required: false,
            bio: '',
            visibility: {
              school: true,
              badge: true,
              department: true,
              grade: false,
              reviews: true,
              resources: true,
            },
            group_card_consent: {
              school: false,
              grade: false,
              department: false,
              name: false,
              student_id: false,
              gender: false,
              nickname: false,
            },
            revision: 1,
          },
        });
      }
      if (url.includes('/api/v1/admin/school-options')) {
        return Response.json({
          items: [
            { id: 'school-default', name: 'Default School' },
            { id: 'school-other', name: 'Other School' },
          ],
          default_school_id: 'school-default',
        });
      }
      return Response.json({ items: [] });
    };

    const session = createSessionStore(fetcher);
    await session.reload();
    const sdk = createAdminSdkClient(fetcher);
    const batchers = createAdminBatchers(() => sdk);
    const resetSpy = vi.spyOn(batchers, 'reset');

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/catalog', component: { template: '<div />' } }],
    });
    await router.push('/catalog');
    await router.isReady();

    const i18n = createI18n({ legacy: false, locale: 'zh-CN', messages: { 'zh-CN': {} }, missingWarn: false, fallbackWarn: false });
    const container = document.createElement('div');
    const app = createApp({
      render: () => h(ScopedCampus, { capability: 'catalog.maintain' }, { default: () => h('div') }),
    });
    app.use(router);
    app.use(i18n);
    app.use(VueQueryPlugin, { queryClient });
    app.provide(hostFetchKey, fetcher);
    app.provide(sessionKey, session);
    app.provide(batchersKey, batchers);
    app.mount(container);

    await nextTick();
    await new Promise((r) => setTimeout(r, 20));
    const defaultSchoolKey = ['00000000-0000-4000-8000-000000000001', 'school-default', 'catalog', 'rows'] as const;
    queryClient.setQueryData(defaultSchoolKey, { items: ['default-secret'] });
    expect(queryClient.getQueryData(defaultSchoolKey)).toEqual({ items: ['default-secret'] });

    // First switch away from server-default school (URL previously had no ?school=).
    await router.replace('/catalog?school=school-other');
    await nextTick();
    await new Promise((r) => setTimeout(r, 20));

    expect(queryClient.getQueryData(defaultSchoolKey)).toBeUndefined();
    expect(resetSpy).toHaveBeenCalled();
    app.unmount();
  });

  it('preserves actor-level platform caches on first school selection and drops ABA stale 401 on useHttp', async () => {
    // 1. First school selection (undefined -> school-1) clears global overview, preserves actor-level platform queues, and account switch wipes all.
    const queryClient = createAdminQueryClient();
    const principalId = ref<string | undefined>('admin-a');
    const schoolId = ref<string | undefined>(undefined);
    const stop = bindAdminQueryScope(queryClient, principalId, schoolId);
    try {
      const globalKey = ['admin-a', 'global', 'overview'] as const;
      const actorKey = ['admin-a', 'actor', 'billing', 'RefundsView', 'refunds'] as const;
      queryClient.setQueryData(globalKey, { pending: 3 });
      queryClient.setQueryData(actorKey, { pages: [{ items: ['r1'], next: '' }], pageParams: [''] });

      schoolId.value = 'school-1';
      expect(queryClient.getQueryData(globalKey)).toBeUndefined();
      expect(queryClient.getQueryData(actorKey)).toBeDefined();

      principalId.value = 'admin-b';
      expect(queryClient.getQueryData(actorKey)).toBeUndefined();
    } finally {
      stop();
    }

    // 2. Inside ScopedCampusContext, ABA school switch (school-a -> school-b -> school-a) drops delayed 401 on useHttp().
    let resolveDelayed401!: (res: Response) => void;
    let resolvePlatform403!: (res: Response) => void;
    const fetcher: typeof fetch = (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('/api/v1/auth/session')) {
        return Promise.resolve(
          Response.json({
            authenticated: true,
            administrator: true,
            consent_required: false,
            content_school_id: 'school-a',
            csrf_token: 'a'.repeat(43),
            phone_bound: true,
            event_retry_reader: false,
            event_retry_operator: false,
            expires_at: '2030-01-01T00:00:00Z',
            profile: {
              id: '00000000-0000-4000-8000-000000000001',
              nickname: 'Admin',
              nickname_required: false,
              bio: '',
              visibility: { school: true, badge: true, department: true, grade: false, reviews: true, resources: true },
              group_card_consent: { school: false, grade: false, department: false, name: false, student_id: false, gender: false, nickname: false },
              revision: 1,
            },
          }),
        );
      }
      if (url.includes('/api/v1/platform-403')) {
        return new Promise<Response>((resolve) => { resolvePlatform403 = resolve; });
      }
      return new Promise<Response>((resolve) => { resolveDelayed401 = resolve; });
    };
    const session = createSessionStore(fetcher);
    await session.reload();
    expect(session.state.value).toBe('member');

    const activeSchool = ref<string | null>('school-a');
    const sharedScope = computed<QueryScope>(() => ({
      principalId: session.session.value?.profile.id ?? null,
      schoolId: activeSchool.value,
    }));

    let schoolHttp!: ReturnType<typeof useHttp>;
    const schoolApp = createApp({
      setup() {
        schoolHttp = useHttp();
        return () => h('div');
      },
    });
    schoolApp.provide(hostFetchKey, fetcher);
    schoolApp.provide(sessionKey, session);
    schoolApp.provide(isSchoolScopedContextKey, true);
    schoolApp.provide(queryScopeKey, sharedScope);
    schoolApp.mount(document.createElement('div'));

    const abaReq = schoolHttp.json('/api/v1/test-aba', (x) => x);
    activeSchool.value = 'school-b';
    activeSchool.value = 'school-a';
    resolveDelayed401(new Response(JSON.stringify({ code: 'unauthenticated' }), { status: 401 }));
    await expect(abaReq).rejects.toMatchObject({ code: 'cancelled', denied: false });
    expect(session.state.value).toBe('member');
    schoolApp.unmount();

    // 3. Outside ScopedCampusContext (platform-wide views like billing refunds), toggling header school MUST NOT swallow a real 403!
    let platformHttp!: ReturnType<typeof useHttp>;
    const platformApp = createApp({
      setup() {
        platformHttp = useHttp();
        return () => h('div');
      },
    });
    platformApp.provide(hostFetchKey, fetcher);
    platformApp.provide(sessionKey, session);
    platformApp.provide(queryScopeKey, sharedScope);
    platformApp.mount(document.createElement('div'));

    const refund403Req = platformHttp.json('/api/v1/platform-403', (x) => x, { method: 'POST', body: { approve: true } });
    activeSchool.value = 'school-c';
    resolvePlatform403(new Response(JSON.stringify({ code: 'billing_forbidden' }), { status: 403 }));
    await expect(refund403Req).rejects.toMatchObject({
      code: 'billing_forbidden',
      status: 403,
      denied: true,
      uncertain: false,
    });
    platformApp.unmount();
  });
});
