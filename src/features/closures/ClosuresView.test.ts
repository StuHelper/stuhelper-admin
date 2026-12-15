// @vitest-environment happy-dom
import type { Closure } from './api';

import { createQueryApp } from '../../../tests/support/query-app';
import { h, nextTick, ref } from 'vue';
import { createMemoryHistory, createRouter, RouterView } from 'vue-router';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '#/shared/api/errors';

import { canProcessClosure, useClosuresAdmin } from './api';
import ClosuresView from './ClosuresView.vue';

const confirm = vi.hoisted(() => vi.fn<(question: string) => Promise<boolean>>());
vi.mock('#/shared/composables/confirm', () => ({ useConfirm: () => confirm }));

const mock = vi.hoisted(() => ({
  json: vi.fn(),
  sessionState: null as null | ReturnType<typeof ref<'guest' | 'member'>>,
}));

vi.mock('#/shared/session', async () => {
  const vue = await import('vue');
  mock.sessionState ??= vue.ref<'guest' | 'member'>('member');
  return {
    useHttp: () => ({ json: mock.json }),
    useSession: () => ({ state: mock.sessionState! }),
  };
});
vi.mock('vue-i18n', () => ({
  useI18n: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? `${key}:${JSON.stringify(values)}` : key,
    te: () => true,
  }),
}));
vi.mock('#/shared/format', async () => {
  const vue = await import('vue');
  return {
    useFormat: () =>
      vue.computed(() => ({
        dateTime: (value: string) => value,
        number: String,
        list: (items: string[]) => items.join(', '),
      })),
  };
});
vi.mock('#/shared/ui/messages', () => ({
  useErrorText: () => (value: string) => `err:${value}`,
}));
vi.mock('#/shared/ui/AdminPage.vue', () => ({
  default: { template: '<div><slot /></div>' },
}));

const blockedClosure = (): Closure => ({
  id: '00000000-0000-4000-8000-000000000010',
  profile_id: '00000000-0000-4000-8000-000000000099',
  state: 'processing',
  revision: 2,
  requested_at: '2026-11-01T00:00:00Z',
  cooling_ends_at: '2026-11-08T00:00:00Z',
  completed_steps: ['assets', 'sessions'],
  skipped_modules: ['open-platform'],
  blocker: 'content_unavailable',
  points_policy: 'forfeit_all_points_and_pending_deductions',
});

const coolingClosure = (): Closure => ({
  ...blockedClosure(),
  id: '00000000-0000-4000-8000-000000000011',
  profile_id: '00000000-0000-4000-8000-000000000088',
  state: 'cooling',
  completed_steps: [],
  blocker: '',
  cooling_ends_at: '2026-11-25T00:00:00Z',
});

const fixedNow = () => Date.parse('2026-11-18T00:00:00Z');
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  mock.json.mockReset();
  if (mock.sessionState) mock.sessionState.value = 'member';
});

async function settle() {
  for (let i = 0; i < 4; i++) {
    await Promise.resolve();
    await nextTick();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function mountView() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/system/closures',
        component: { render: () => h(ClosuresView, { now: fixedNow }) },
      },
      { path: '/', component: { template: '<p>Home</p>' } },
    ],
  });
  const root = document.createElement('div');
  document.body.append(root);
  const app = createQueryApp({ render: () => h(RouterView) });
  app.use(router);
  await router.push('/system/closures');
  app.mount(root);
  await settle();
  cleanups.push(() => {
    app.unmount();
    root.remove();
  });
  return { root, router };
}

describe('Account closures administration', () => {
  it('sends queue filters and follows the server cursor even on a short page', async () => {
    const row = blockedClosure();
    mock.json.mockResolvedValue({ items: [row], next_cursor: row.id });
    const api = useClosuresAdmin();
    const filters = { state: 'processing', blocker: 'content_unavailable', actionable: true } as const;
    const page = await api.list('', undefined, filters);
    expect(page.next).toBe(row.id);
    await api.list(page.next, undefined, filters);
    expect(mock.json.mock.lastCall?.[2].query).toMatchObject({ ...filters, after: row.id });
  });

  it('enforces cooling deadline and terminal states in canProcessClosure', () => {
    expect(canProcessClosure(blockedClosure(), fixedNow())).toBe(true);
    expect(canProcessClosure(coolingClosure(), fixedNow())).toBe(false);
    expect(
      canProcessClosure({ ...blockedClosure(), state: 'closed' }, fixedNow()),
    ).toBe(false);
    expect(
      canProcessClosure(
        { ...blockedClosure(), state: 'cancelled' },
        fixedNow(),
      ),
    ).toBe(false);
  });

  it('retries an uncertain closure process request with the original idempotency key and blocks navigation', async () => {
    const keys: string[] = [];
    let fail = true;
    mock.json.mockImplementation(
      async (
        path: string,
        _validate: unknown,
        options?: { key?: string; method?: string },
      ) => {
        if (options?.method === 'POST') {
          keys.push(options.key ?? '');
          if (fail) {
            fail = false;
            throw new ApiError('network', true);
          }
          return {
            ...blockedClosure(),
            state: 'closed',
            blocker: '',
            completed_steps: ['assets', 'sessions', 'authorizations', 'content'],
            completed_at: '2026-11-18T00:01:00Z',
            revision: 3,
          };
        }
        if (path.endsWith('/00000000-0000-4000-8000-000000000010'))
          return blockedClosure();
        return { items: [blockedClosure(), coolingClosure()] };
      },
    );

    confirm.mockReset().mockResolvedValue(false);

    const { root, router } = await mountView();
    const openButtons = [...document.querySelectorAll('button')].filter((btn) =>
      btn.textContent?.includes('page.common.open'),
    );
    expect(openButtons.length).toBe(2);
    openButtons[0]!.click();
    await settle();

    const processBtn = [...document.querySelectorAll('button')].find((btn) =>
      btn.textContent?.includes('page.closures.process'),
    );
    expect(processBtn).toBeDefined();
    expect(processBtn!.disabled).toBe(false);
    processBtn!.click();
    await settle();
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('page.closures.process'));
    expect(keys).toHaveLength(0);
    confirm.mockResolvedValueOnce(true);
    processBtn!.click();
    await settle();

    await router.push('/');
    expect(router.currentRoute.value.path).toBe('/system/closures');
    expect(confirm).toHaveBeenCalledWith('page.common.leaveUncertain');

    const retryBtn = [...document.querySelectorAll('button')].find((btn) =>
      btn.textContent?.includes('page.common.retryOriginal'),
    );
    expect(retryBtn).toBeDefined();
    retryBtn!.click();
    await settle();

    expect(keys).toHaveLength(2);
    expect(keys[0]).not.toBe('');
    expect(keys[1]).toBe(keys[0]);
    expect(document.body.textContent).toContain(
      'page.closures.completedNotice',
    );
    expect(root.textContent).toContain(blockedClosure().id.slice(-8));
    expect(root.textContent).not.toContain(blockedClosure().profile_id);
  });

  it('discards delayed detail after a list refresh loses access', async () => {
    let finishDetail!: (row: Closure) => void;
    let refuseList!: (error: ApiError) => void;
    const detail = new Promise<Closure>((resolve) => { finishDetail = resolve; });
    const list = new Promise<{ items: Closure[] }>((_resolve, reject) => { refuseList = reject; });
    let refreshing = false;
    mock.json.mockImplementation(async (path: string) => {
      if (path.endsWith(blockedClosure().id)) return refreshing ? detail : blockedClosure();
      return refreshing ? list : { items: [blockedClosure()] };
    });
    const { root } = await mountView();
    const buttons = (key: string) => [...document.querySelectorAll('button')]
      .filter((button) => button.textContent?.includes(key));
    buttons('page.common.open')[0]!.click();
    await settle();
    refreshing = true;
    const [listButton, detailButton] = buttons('page.common.refresh');
    listButton!.click();
    detailButton!.click();
    refuseList(new ApiError('forbidden', false, 403));
    await settle();
    finishDetail(blockedClosure());
    await settle();
    expect(root.textContent).not.toContain(blockedClosure().profile_id);
    expect(document.body.textContent).not.toContain('page.closures.blockers.content_unavailable');
  });

  it('clears listed closures and open detail when permission is revoked', async () => {
    let denied = false;
    mock.json.mockImplementation(async (path: string) => {
      if (denied) throw new ApiError('forbidden', false, 403);
      if (path.endsWith('/00000000-0000-4000-8000-000000000010'))
        return blockedClosure();
      return { items: [blockedClosure()] };
    });

    const { root } = await mountView();
    expect(root.textContent).toContain(blockedClosure().id.slice(-8));
    expect(root.textContent).not.toContain(blockedClosure().profile_id);

    const openBtn = [...document.querySelectorAll('button')].find((btn) =>
      btn.textContent?.includes('page.common.open'),
    );
    openBtn!.click();
    await settle();
    expect(document.body.textContent).toContain(
      'page.closures.blockers.content_unavailable',
    );
    expect(document.body.textContent).not.toContain(blockedClosure().profile_id);

    denied = true;
    const refreshButtons = [...document.querySelectorAll('button')].filter(
      (btn) => btn.textContent?.includes('page.common.refresh'),
    );
    refreshButtons.at(-1)!.click();
    await settle();

    expect(root.textContent).not.toContain(
      '00000000-0000-4000-8000-000000000099',
    );
    expect(document.body.textContent).not.toContain(
      'page.closures.blockers.content_unavailable',
    );
  });
});
