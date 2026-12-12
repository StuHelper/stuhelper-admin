// @vitest-environment happy-dom
import { VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { computed, createApp, h, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';
import { expect, it, vi } from 'vitest';
import { bindAdminQueryScope, createAdminQueryClient } from '#/app/queryClient';
import CategoriesView from '#/features/resources/CategoriesView.vue';
import { queryScopeKey } from '#/shared/query';
import { createShellState, shellStateKey } from '#/shared/shell-state';
import AdminShell from './AdminShell.vue';

vi.mock('#/locales', () => ({ setLocale: vi.fn(), supportedLocales: ['en-US'] }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string) => key, te: () => true, locale: ref('en-US') }) }));
vi.mock('./CommandPalette.vue', () => ({ default: { render: () => null } }));
vi.mock('./HealthBadge.vue', () => ({ default: { render: () => null } }));
vi.mock('./SchoolSwitcher.vue', () => ({ default: { render: () => null } }));

const actor = ref<string>();
const state = ref<'loading' | 'member'>('loading');
const requests: string[] = [];
vi.mock('#/shared/session', () => ({
  useSession: () => ({
    state,
    session: computed(() => actor.value ? { profile: { id: actor.value } } : null),
  }),
  useHttp: () => ({
    async json(path: string) {
      expect(path).toBe('/api/v1/resources/categories');
      const owner = actor.value ?? 'anonymous';
      requests.push(owner);
      return {
        items: [{ id: 'fixture', names: { 'en-US': 'Category for ' + owner }, fields: [], order: 0, enabled: true }],
        next_cursor: '',
      };
    },
  }),
}));

it('loads categories once after delayed session discovery and isolates account changes without remounting for locale changes', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: AdminShell, children: [
      { path: 'resources/categories', component: CategoriesView },
    ] }],
  });
  const client = createAdminQueryClient();
  const stop = bindAdminQueryScope(client, actor, ref(undefined));
  const app = createApp({ render: () => h(RouterView) });
  app.use(createPinia());
  app.use(VueQueryPlugin, { queryClient: client });
  app.provide(queryScopeKey, computed(() => ({ principalId: actor.value, schoolId: null })));
  app.provide(shellStateKey, createShellState());
  app.use(router);
  await router.push('/resources/categories');
  const root = document.createElement('div');
  document.body.append(root);
  app.mount(root);
  try {
    await nextTick();
    expect.soft(requests).toEqual([]);
    actor.value = 'first';
    state.value = 'member';
    await vi.waitFor(() => expect(root.textContent).toContain('Category for first'));
    await router.replace({ query: { lang: 'en-US' } });
    await nextTick();
    expect(requests).toEqual(['first']);
    actor.value = 'second';
    await vi.waitFor(() => expect(root.textContent).toContain('Category for second'));
    expect(root.textContent).not.toContain('Category for first');
    expect(requests).toEqual(['first', 'second']);
  } finally {
    app.unmount();
    root.remove();
    stop();
  }
});
