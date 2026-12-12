import { h, ref } from 'vue';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
import { expect, it, vi } from 'vitest';
import { createQueryApp } from '../../../tests/support/query-app';
import { accountJumpKey, createAccountJumpStore } from '#/shared/account-jump';
import ReadingCasesView from '#/features/guard/ReadingCasesView.vue';
import UserOverviewView from './UserOverviewView.vue';

const { json, overview } = vi.hoisted(() => ({ json: vi.fn(), overview: vi.fn() }));
vi.mock('#/shared/session', () => ({
  sessionKey: Symbol('session'),
  useHttp: () => ({ json }),
  useSession: () => ({ session: ref({ profile: { id: 'operator' } }), state: ref('member') }),
}));
vi.mock('#/shared/capabilities', () => ({ useCapabilities: () => ({ has: () => true }) }));
vi.mock('#/shared/navigation', () => ({ useNavigation: () => ({ canShow: () => true }) }));
vi.mock('#/features/overview/api', () => ({ getAdminUserOverview: overview }));
vi.mock('#/features/information-query/UserSearch.vue', () => ({
  default: { props: ['modelValue'], template: '<output>{{ modelValue?.nickname }}</output>' },
}));
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    locale: ref('en-US'),
    t: (key: string, params?: { amount: string }) => params?.amount ? params.amount + ' Ivory' : key,
    te: () => true,
  }),
}));

it('shows the nickname and exact Ivory balance and hands off the case filter once without an account in its URL', async () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/users/:principal', component: UserOverviewView, props: true },
      { path: '/system/lookup', component: { template: '<div />' } },
      { path: '/moderation/reading-cases', component: ReadingCasesView },
    ],
  });
  const jump = createAccountJumpStore();
  const app = createQueryApp({ render: () => h(RouterView) });
  app.use(router);
  app.provide(accountJumpKey, jump);
  const root = document.createElement('div');
  const hidden = { authorized: false };
  overview.mockResolvedValue({
    account: hidden, verification: hidden, qq_binding: hidden, content: hidden,
    profile: { authorized: true, nickname: 'Fixture user' },
    billing: { authorized: true, ivory_minor: 1230 },
    guard: { authorized: true, restricted: false },
  });
  json.mockResolvedValue({ items: [] });
  await router.push('/users/fixture-private?school=campus');
  app.mount(root);
  try {
    await vi.waitFor(() => expect(root.textContent).toContain('12.30 Ivory'));
    expect(root.querySelector('header')?.textContent).toContain('Fixture user');
    expect(root.textContent).not.toContain('fixture-private');
    root.querySelector<HTMLButtonElement>('[data-testid="user-domain-guard"] button')!.click();
    await vi.waitFor(() => expect(json).toHaveBeenCalledOnce());
    expect(router.currentRoute.value.fullPath).toBe('/moderation/reading-cases?school=campus');
    expect(json.mock.calls[0]![2].query.subject).toBe('fixture-private');
    expect(jump.consume('readingCases')).toBeUndefined();
    expect(root.querySelector('output')?.textContent).toBe('Fixture user');
    expect(root.querySelector('label[for="reading-cases-stage"]')?.textContent).toBe('page.readingCases.queueFilter');
    expect(root.querySelector('#reading-cases-stage')?.getAttribute('role')).toBe('combobox');
  } finally {
    app.unmount();
  }
});
