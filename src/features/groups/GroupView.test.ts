import { checkNumber } from '../../../tests/support/form-page';
// @vitest-environment happy-dom
import { createQueryApp } from '../../../tests/support/query-app';
import { h, nextTick, ref } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { LeaveCheck } from '#/shared/composables/leave';
import { createSessionStore, sessionKey } from '#/shared/session';

import GroupView from './GroupView.vue';

let leaveGuardFn: LeaveCheck | undefined;
const confirm = vi.hoisted(() => vi.fn(async (_question: string) => false));
vi.mock('#/shared/composables/confirm', () => ({ useConfirm: () => confirm }));

vi.mock('vue-router', () => ({
  onBeforeRouteLeave: (fn: LeaveCheck) => {
    leaveGuardFn = fn;
  },
  onBeforeRouteUpdate: () => {},
  RouterLink: (
    props: { to?: string },
    { slots }: { slots: { default?: () => unknown } },
  ) => h('a', { href: props.to }, slots.default?.() as never),
}));

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return {
    ...actual,
    useI18n: () => ({
      locale: ref('zh-CN'),
      t: (key: string, values?: Record<string, unknown>) =>
        values ? `${key}:${JSON.stringify(values)}` : key,
      te: (key: string) =>
        key.startsWith('page.groups.ruleKinds.keyword') ||
        !key.includes('unknown_custom_rule'),
    }),
  };
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
  leaveGuardFn = undefined;
  vi.restoreAllMocks();
});

const zero = '0001-01-01T00:00:00Z';
const makeConfig = (id: string, name: string, number: string) => ({
  accept_alumni: false,
  accept_temporary: true,
  auto_actions: ['warn'],
  auto_card: false,
  block_links: false,
  bot_enabled: true,
  card_template: '{name}',
  check_card: true,
  cooldown_seconds: 300,
  dice_sides: 6,
  frequency_limit: 8,
  frequency_seconds: 10,
  discoverable: true, category: 'course', description: 'Algorithms', password_hint: '',
  grace_policy_managed: false, grace_seconds: 72 * 3600,
  id,
  keywords: ['spam'],
  mode: 'before',
  mute_probability: 10,
  mute_seconds: 60,
  name,
  number,
  password_set: false,
  pity: 10,
  remind_card: true,
  reminder_seconds: 24 * 3600,
  repeat_threshold: 5,
  require_student: true, require_qq_connect: false,
  retention_seconds: 7 * 86_400,
  revision: 3,
  rules_template: 'Be kind',
  school: 'buaa',
  warning_limit: 3,
  welcome: 'Welcome',
});

const makeMember = (owner: string, displayLabel?: string) => ({
  deadline: '2026-11-12T00:00:00Z',
  display_label: displayLabel,
  exempt: false,
  extended: false,
  failures: 0,
  id: owner,
  joined: true,
  last_play: zero,
  muted_until: zero,
  owner,
  password: false,
  reminder: zero,
  state: 'grace',
});

describe('GroupView route switching, uncertain write locking, and rule localization (A-16, A-20)', () => {
  it('reloads group header and panels when route param id changes, locks modal and leave guard on uncertain command, and localizes hit rules', async () => {
    const groupId = ref('g1');
    let failCommand = true;
    const posts: Array<[string, null | string]> = [];
    let resolved = false;

    const fetcher: typeof fetch = async (input, init) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (init?.method === 'POST' && path.endsWith('/commands')) {
        posts.push([path, new Headers(init.headers).get('Idempotency-Key')]);
        if (failCommand) {
          return new Response('gateway timeout', { status: 503 });
        }
        return Response.json({
          action: 'recheck',
          detail: '',
          id: 'act-1',
          state: 'unknown',
          value: 0,
        });
      }
      if (path === '/api/v1/groups/g1') {
        return Response.json(makeConfig('g1', 'Algorithms Q&A', '****4821'));
      }
      if (path === '/api/v1/groups/g2') {
        return Response.json(makeConfig('g2', 'Physics Lab', '****9999'));
      }
      if (path === '/api/v1/groups/g1/members') {
        return Response.json({ items: [makeMember('user-7', 'First group member')], next_cursor: '' });
      }
      if (path === '/api/v1/groups/g2/members') {
        return Response.json({
          items: [makeMember('user-42', 'Selected member'), makeMember('user-99', 'Other member')],
          next_cursor: '',
        });
      }
      if (path === '/api/v1/groups/g2/actions/act-1' && resolved) {
        return Response.json({
          id: 'act-1', group: 'g2', actor: { issuer: 'issuer', subject: 'admin' },
          capability: 'groups.read', command: { kind: 'recheck', target: 'user-42' },
          state: 'succeeded', result: '', created: zero,
        });
      }
      if (path.endsWith('/hits')) {
        return Response.json({
          items: [
            {
              id: 'hit-1',
              message: 'msg-1',
              owner: 'user-42',
              rules: ['keyword'],
              state: 'pending',
            },
          ],
          next_cursor: '',
        });
      }
      return Response.json({ items: [], next_cursor: '' });
    };

    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal(
      'window',
      Object.assign(globalThis.window, {
        location: {
          assign: vi.fn(),
          href: 'http://localhost/',
          origin: 'http://localhost',
        },
      }),
    );

    const store = createSessionStore(fetcher);
    const root = document.createElement('div');
    document.body.append(root);
    const app = createQueryApp({
      setup: () => () => h(GroupView, { id: groupId.value }),
    });
    app.provide(sessionKey, store);
    app.mount(root);
    cleanups.push(() => {
      app.unmount();
      root.remove();
    });

    await vi.waitFor(() => {
      expect(root.textContent).toContain('Algorithms Q&A');
      expect(root.textContent).toContain('First group member');
      expect(root.textContent).not.toContain('user-7');
    });

    // A-16 (1): Navigating from /qq/groups/g1 to /qq/groups/g2 must reload header & members!
    groupId.value = 'g2';
    await vi.waitFor(() => {
      expect(root.textContent).toContain('Physics Lab');
      expect(root.textContent).toContain('Selected member');
      expect(root.textContent).not.toContain('user-42');
    });
    expect(root.textContent).not.toContain('First group member');

    // A-20: Hits tab localizes rule code via page.groups.ruleKinds.keyword
    const hitsTab = [...root.querySelectorAll('[role="tab"]')].find((el) =>
      el.textContent?.includes('page.groups.tabs.hits'),
    ) as HTMLElement | undefined;
    hitsTab?.click();
    await vi.waitFor(() => {
      expect(root.textContent).toContain('page.groups.ruleKinds.keyword');
    });

    const membersTab = [...root.querySelectorAll('[role="tab"]')].find((el) =>
      el.textContent?.includes('page.groups.tabs.members'),
    ) as HTMLElement | undefined;
    membersTab?.click();
    await nextTick();

    // A-16 (2): Uncertain command locks leave guard and prevents switching target to user-99
    const manageButtons = () =>
      [...root.querySelectorAll<HTMLButtonElement>('button')].filter((b) =>
        b.textContent?.includes('page.groups.manage'),
      );
    manageButtons()[0]?.click();
    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('page.groups.commandTitle');
      expect(document.body.textContent).toContain('Selected member');
      expect(document.body.textContent).not.toContain('user-42');
    });

    const sendBtn = [
      ...document.querySelectorAll<HTMLButtonElement>('.ant-modal button'),
    ].find((b) => b.textContent?.includes('page.groups.send'));
    sendBtn?.click();

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('page.common.uncertain');
    });

    // Leave guard must block route navigation while command outcome is uncertain
    expect(await leaveGuardFn?.()).toBe(false);
    expect(confirm).toHaveBeenCalledWith('page.common.leaveUncertain');

    // Clicking manage on user-99 must NOT switch draft.target while uncertain!
    expect(manageButtons()[1]?.disabled).toBe(true);
    manageButtons()[1]?.click();
    await nextTick();
    expect(document.body.textContent).toContain('Selected member');
    expect(document.body.textContent).not.toContain('user-42');

    groupId.value = 'g1';
    await vi.waitFor(() => expect(root.textContent).toContain('Algorithms Q&A'));
    const modalButton = (key: string) =>
      [...document.querySelectorAll<HTMLButtonElement>('.ant-modal button')].find((b) => b.textContent?.includes(key));
    failCommand = false;
    expect(modalButton('page.common.retryOriginal')).toBeTruthy();
    modalButton('page.common.retryOriginal')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('page.groups.states.unknown'));
    expect(posts).toHaveLength(2);
    expect(posts[0]?.[0]).toBe('/api/v1/groups/g2/commands');
    expect(posts[0]?.[1]).toBeTruthy();
    expect(posts[1]).toEqual(posts[0]);
    expect(manageButtons()[0]?.disabled).toBe(true);
    expect(await leaveGuardFn?.()).toBe(false);
    resolved = true;
    modalButton('page.common.refresh')!.click();
    await vi.waitFor(() => expect(manageButtons()[0]?.disabled).toBe(false));
    expect(posts).toHaveLength(2);
  }, 20_000);
});

const makeAction = (id: string, state: string) => ({
  actor: { issuer: 'issuer', subject: 'private-operator' },
  actor_display_label: 'Group moderator',
  capability: 'groups.manage',
  command: { kind: 'warn', target: 'private-member' },
  created: zero,
  group: 'g1',
  id,
  result: '',
  state,
  target_display_label: state === 'failed' ? 'Failed action target' : 'Pending action target',
});

function mountGroup(fetcher: typeof fetch) {
  vi.stubGlobal('fetch', fetcher);
  const root = document.createElement('div');
  document.body.append(root);
  const app = createQueryApp(() => h(GroupView, { id: 'g1' }));
  app.provide(sessionKey, createSessionStore(fetcher));
  app.mount(root);
  cleanups.push(() => {
    app.unmount();
    root.remove();
    vi.unstubAllGlobals();
  });
  return root;
}

function openTab(root: HTMLElement, tab: string) {
  const label = `page.groups.tabs.${tab}`;
  [...root.querySelectorAll<HTMLElement>('[role="tab"]')].find((item) => item.textContent?.trim() === label)!.click();
}

function groupButton(container: ParentNode, key: string) {
  return [...container.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent?.trim() === key);
}

it('targets an exempt member, a pending action, or a failed action with the correct command', async () => {
  const writes: { body: unknown; key: null | string }[] = [];
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if (path.endsWith('/g1')) return Response.json(makeConfig('g1', 'Group ONE', '****4821'));
    if (path.endsWith('/members')) return Response.json({ items: [{ ...makeMember('m-1', 'Exempt member'), exempt: writes.length === 0 }], next_cursor: '' });
    if (path.endsWith('/actions/unknown-1')) return Response.json(makeAction('unknown-1', 'succeeded'));
    if (path.endsWith('/actions')) {
      return Response.json({ items: [
        makeAction('pending-1', writes.length > 1 ? 'cancelled' : 'pending'),
        makeAction('failed-1', 'failed'),
        makeAction('unknown-1', 'unknown'),
        makeAction('executing-1', 'executing'),
      ], next_cursor: '' });
    }
    if (path.endsWith('/commands')) {
      const body = JSON.parse(String(init?.body));
      writes.push({ body, key: new Headers(init?.headers).get('Idempotency-Key') });
      const state = body.kind === 'cancel_action' ? 'cancelled' : (body.kind === 'retry_action' ? 'pending' : 'succeeded');
      return Response.json({ action: body.kind, detail: '', id: 'result-1', state, value: 0 });
    }
    return Response.json({ items: [], next_cursor: '' });
  };
  const root = mountGroup(fetcher);
  const closeAndWait = async () => {
    await vi.waitFor(() => expect(document.body.textContent).toContain('page.groups.commandSent'));
    document.querySelector<HTMLButtonElement>('.ant-modal-close')!.click();
    await nextTick();
  };
  const send = () => {
    document.querySelector<HTMLFormElement>('.ant-modal form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  };

  const unexempt = 'page.groups.commands.unexempt';
  await vi.waitFor(() => expect(groupButton(root, unexempt)).toBeDefined());
  groupButton(root, unexempt)!.click();
  await vi.waitFor(() => {
    expect(groupButton(document, 'page.groups.send')?.disabled).toBe(false);
    expect(document.querySelector('#group-command-text')).toBeNull();
    expect(document.body.textContent).toContain('Exempt member');
    expect(document.body.textContent).not.toContain('m-1');
  });
  send();
  await closeAndWait();

  openTab(root, 'actions');
  const cancelAction = 'page.groups.commands.cancel_action';
  const retryAction = 'page.groups.commands.retry_action';
  await vi.waitFor(() => expect(groupButton(root, cancelAction)).toBeDefined());
  expect(root.textContent).toContain('Group moderator');
  expect(root.textContent).not.toContain('private-operator');
  expect(root.textContent).not.toContain('private-member');
  const refresh = [...root.querySelectorAll<HTMLButtonElement>('button')].filter((item) => item.textContent?.trim() === 'page.common.refresh');
  expect(refresh).toHaveLength(2);
  refresh[0]!.click();
  await vi.waitFor(() => expect(document.querySelector('.ant-modal')?.textContent).toContain('page.groups.states.succeeded'));
  document.querySelector<HTMLButtonElement>('.ant-modal-close')!.click();
  await nextTick();
  groupButton(root, cancelAction)!.click();
  await vi.waitFor(() => expect(document.querySelector('.ant-modal form')?.textContent).toContain('Pending action target'));
  send();
  await closeAndWait();

  groupButton(root, retryAction)!.click();
  await vi.waitFor(() => expect(document.querySelector('.ant-modal form')?.textContent).toContain('Failed action target'));
  send();
  await closeAndWait();

  expect(writes.map(({ body }) => body)).toEqual([
    { kind: 'unexempt', target: 'm-1' },
    { kind: 'cancel_action', target: 'pending-1' },
    { kind: 'retry_action', target: 'failed-1' },
  ]);
  expect(new Set(writes.map(({ key }) => key)).size).toBe(3);
  await vi.waitFor(() => expect(groupButton(root, cancelAction)).toBeUndefined());
});

it('clears the entire group workspace after any collection loses read access', async () => {
  let releaseActions: (response: Response) => void = () => {};
  let pending: AbortSignal | null | undefined;
  const delayedActions = new Promise<Response>((resolve) => { releaseActions = resolve; });
  const fetcher: typeof fetch = async (input, init) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if (path.endsWith('/g1')) return Response.json(makeConfig('g1', 'Private Group', '****4821'));
    if (path.endsWith('/members')) return Response.json({ items: [makeMember('private-member')], next_cursor: '' });
    if (path.endsWith('/actions')) {
      pending = init?.signal;
      return delayedActions;
    }
    if (path.endsWith('/reports')) return Response.json({ code: 'groups_forbidden' }, { status: 403 });
    return Response.json({ items: [], next_cursor: '' });
  };
  const root = mountGroup(fetcher);
  await vi.waitFor(() => expect(root.textContent).toContain('page.groups.unnamedAccount'));
  openTab(root, 'actions');
  await vi.waitFor(() => expect(pending).toBeDefined());
  openTab(root, 'reports');
  await vi.waitFor(() => expect(root.textContent).toContain('page.errors.forbidden'));
  expect(root.textContent).not.toContain('Private Group');
  expect(root.textContent).not.toContain('private-member');
  expect(root.querySelectorAll('[role="tab"]')).toHaveLength(0);
  expect(pending?.aborted).toBe(true);

  releaseActions(Response.json({ items: [makeAction('late-action', 'unknown')], next_cursor: '' }));
  await nextTick();
  expect(root.textContent).not.toContain('private-operator');
});

it('keeps empty, fractional and out of range group command minutes invalid for all commands', async () => {
  const root = mountGroup(async url => {
    if (String(url).includes('/members')) return Response.json({ items: [makeMember('m-1', 'Test member')], next_cursor: '' });
    return Response.json(makeConfig('g1', 'Group', '****4821'));
  });
  await vi.waitFor(() => expect(groupButton(root, 'page.groups.manage')).toBeTruthy());
  groupButton(root, 'page.groups.manage')!.click();
  await vi.waitFor(() => expect(document.querySelector('#group-command-kind')).toBeTruthy());
  const select = document.querySelector<HTMLSelectElement>('#group-command-kind')!;
  for (const [kind, minimum, maximum] of [['extend', 1, 525600], ['mute', 1, 43200], ['blacklist', 0, 525600]] as const) {
    select.value = kind;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await nextTick();
    await checkNumber(document.querySelector<HTMLInputElement>('#group-command-minutes')!, minimum, [minimum - 1, 1.5, maximum + 1]);
  }
});
