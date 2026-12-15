// @vitest-environment happy-dom
import { buildApiError } from '@stuhelper/sdk/errors';
import { computed, effectScope, nextTick, ref, watch } from 'vue';

import { describe, expect, it, vi } from 'vitest';

import { createAdminQueryClient } from '#/app/queryClient';
import type { QueryScope } from '#/shared/query';
import { adminFailure, ApiError } from '../api/errors';
import {
  useLatestRequest,
  useMutation,
  useScopedInfiniteQuery,
  useScopedMutation,
  useScopedQuery,
} from './async';

describe('TanStack Vue Query scoped loaders (useScopedQuery / useScopedInfiniteQuery / useScopedMutation)', () => {
  it('locks an unrecognized receipt across retry, repeat and different writes', async () => {
    const scope = effectScope();
    const action = scope.run(() => useScopedMutation({ queryClient: createAdminQueryClient() }))!;
    const send = vi.fn(async () => adminFailure(new ApiError('write_response_unrecognized', true, 200)));
    await action.run('save', {}, send);
    expect(action.error.value).toBe('write_response_unrecognized');
    expect(action.uncertain.value).toBe(true);
    action.dismiss();
    await action.retry();
    await action.run('save', {}, send);
    await action.run('other', {}, send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(action.error.value).toBe('write_response_unrecognized');
    scope.stop();
  });

  it('ends pagination when a cursor returns to an earlier page', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    const cursors: string[] = [];
    const paged = scope.run(() => useScopedInfiniteQuery(
      () => ['member', 'school', 'cyclic-list'],
      async (cursor) => {
        cursors.push(cursor);
        return { items: [cursor || 'first'], next: cursor === 'a' ? 'b' : 'a' };
      },
      { immediate: false, queryClient },
    ))!;
    await paged.reload();
    await paged.loadMore();
    await paged.loadMore();
    expect(paged.next.value).toBe('');
    await paged.loadMore();
    expect(cursors).toEqual(['', 'a', 'b']);
    expect(paged.items.value).toEqual(['first', 'a', 'b']);
    scope.stop();
  });

  it('shares an in-flight next page across repeated requests', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    const cursors: string[] = [];
    const paged = scope.run(() => useScopedInfiniteQuery(
      () => ['member', 'school', 'same-page'],
      async (cursor) => {
        cursors.push(cursor);
        return { items: [cursor || 'first'], next: cursor ? '' : 'a' };
      },
      { queryClient },
    ))!;
    await paged.reload();
    await Promise.all([paged.loadMore(), paged.loadMore()]);
    expect(cursors).toEqual(['', 'a']);
    expect(paged.items.value).toEqual(['first', 'a']);
    scope.stop();
  });

  it('appends pages and keeps shown rows when the next page fails', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    let fail = false;
    const paged = scope.run(() =>
      useScopedInfiniteQuery(
        (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'test', 'append-keep'],
        async (cursor) => {
          if (fail) throw new ApiError('network');
          return cursor
            ? { items: [3], next: '' }
            : { items: [1, 2], next: 'c2' };
        },
        { queryClient },
      ),
    );
    if (!paged) throw new Error('scope');
    await paged.reload();
    expect(paged.items.value).toEqual([1, 2]);
    fail = true;
    await paged.loadMore();
    expect(paged.items.value).toEqual([1, 2]);
    expect(paged.error.value).toBe('network');
    fail = false;
    await paged.loadMore();
    expect(paged.items.value).toEqual([1, 2, 3]);
    expect(paged.next.value).toBe('');
    scope.stop();
  });

  it('clears private rows and triggers onDenied when access is revoked', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    let denied = false;
    const onDenied = vi.fn();
    const paged = scope.run(() =>
      useScopedInfiniteQuery(
        (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'test', 'revoked-paged'],
        async () => {
          if (denied) throw new ApiError('forbidden', false, 403);
          return { items: ['private'], next: 'more' };
        },
        { onDenied, queryClient },
      ),
    );
    if (!paged) throw new Error('scope');
    await paged.reload();
    denied = true;
    await paged.loadMore();
    expect(paged.items.value).toEqual([]);
    expect(onDenied).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it('invokes onDenied in useScopedQuery and useMutation only on 401/403', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    const asyncDenied = vi.fn();
    const mutationDenied = vi.fn();
    const single = scope.run(() =>
      useScopedQuery(
        (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'test', 'denied-single'],
        async () => {
          throw new ApiError('billing_forbidden', false, 403);
        },
        { onDenied: asyncDenied, queryClient },
      ),
    );
    const write = scope.run(() => useMutation({ onDenied: mutationDenied, queryClient }));
    if (!single || !write) throw new Error('scope');

    await single.reload();
    expect(asyncDenied).toHaveBeenCalledTimes(1);

    await write.run('op-1', { a: 1 }, async () => {
      throw new ApiError('conflict', false, 409);
    });
    expect(mutationDenied).not.toHaveBeenCalled();

    await write.run('op-2', { a: 2 }, async () => {
      throw new ApiError('unauthenticated', false, 401);
    });
    expect(mutationDenied).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it('invalidates previous work on replacement, clearing and scope disposal', () => {
    const scope = effectScope();
    const request = scope.run(useLatestRequest)!;
    const first = request.start();
    const second = request.start();
    expect(first.signal.aborted).toBe(true);
    expect(first.isCurrent()).toBe(false);
    expect(second.isCurrent()).toBe(true);
    request.clear();
    expect(second.isCurrent()).toBe(false);
    const last = request.start();
    scope.stop();
    expect(last.isCurrent()).toBe(false);
  });

  it('clears the pagination spinner and ignores a page resolved after access loss', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    type Page = { items: number[]; next: string };
    let finishPage!: (page: Page) => void;
    const pendingPage = new Promise<Page>((resolve) => {
      finishPage = resolve;
    });
    const paged = scope.run(() =>
      useScopedInfiniteQuery(
        (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'test', 'clear-spinner'],
        async (cursor) => (cursor ? pendingPage : { items: [1], next: 'second' }),
        { queryClient },
      ),
    )!;
    await paged.reload();
    const more = paged.loadMore();
    expect(paged.appending.value).toBe(true);
    paged.clear();
    finishPage({ items: [2], next: '' });
    await more;
    expect(paged.items.value).toEqual([]);
    expect(paged.appending.value).toBe(false);
    scope.stop();
  });

  it('ignores a stale response after a newer load', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    const resolvers: ((value: string) => void)[] = [];
    const value = scope.run(() =>
      useScopedQuery(
        (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'test', 'stale-single'],
        () => new Promise<string>((resolve) => resolvers.push(resolve)),
        { queryClient },
      ),
    );
    if (!value) throw new Error('scope');
    const first = value.reload();
    const second = value.reload();
    resolvers[1]?.('new');
    await second;
    resolvers[0]?.('old');
    await first;
    expect(value.data.value).toBe('new');
    scope.stop();
  });

  it('preserves original onSuccess across rejected calls and same-signature replays, and isolates watch(busy) chains', async () => {
    const queryClient = createAdminQueryClient();
    const scope1 = effectScope();
    const write1 = scope1.run(() => useScopedMutation({ queryClient }))!;
    let attempts = 0;
    const hooks: string[] = [];

    await write1.run(
      'op:a',
      { rev: 1 },
      async (body) => {
        attempts += 1;
        if (attempts === 1) throw new ApiError('network', true);
        return { rev: body.rev };
      },
      { onSuccess: () => hooks.push('orig') },
    );
    expect(write1.uncertain.value).toBe(true);

    // Different signature rejected without overwriting uncertainHook.
    await write1.run('op:b', { rev: 2 }, async () => ({ rev: 2 }), {
      onSuccess: () => hooks.push('rejected'),
    });
    expect(write1.error.value).toBe('retry_required');

    // Same-signature run() replays original body & keeps original onSuccess.
    const replayed = await write1.run('op:a', { rev: 99 }, async () => ({ rev: 99 }), {
      onSuccess: () => hooks.push('replaced'),
    });
    expect(replayed).toEqual({ rev: 1 });
    expect(hooks).toEqual(['orig']);
    scope1.stop();

    // Synchronous watch(busy) sequential chain keeps results and callbacks isolated.
    const scope2 = effectScope();
    const seqHooks: string[] = [];
    let secondCall: Promise<unknown> | undefined;
    const write2 = scope2.run(() => {
      const m = useScopedMutation({ queryClient });
      watch(
        m.busy,
        (now, prev) => {
          if (prev && !now && !secondCall) {
            secondCall = m.run('second', {}, async () => 'r2', {
              onSuccess: () => seqHooks.push('h2'),
            });
          }
        },
        { flush: 'sync' },
      );
      return m;
    })!;
    const r1 = await write2.run('first', {}, async () => 'r1', {
      onSuccess: () => seqHooks.push('h1'),
    });
    const r2 = await secondCall;
    expect(r1).toBe('r1');
    expect(r2).toBe('r2');
    expect(seqHooks).toEqual(['h1', 'h2']);
    scope2.stop();
  });

  it('preserves uncertain idempotency lock across school switch on platform-wide writes, while isolating account switches and school-scoped ABA writes', async () => {
    const queryClient = createAdminQueryClient();
    const activeScope = ref<QueryScope>({ principalId: 'admin-a', schoolId: 'school-1' });
    const onDenied = vi.fn();
    const onSuccess = vi.fn();
    const effect = effectScope();

    // 1. Platform-wide mutation (default schoolScoped: false): toggling header school must NOT drop uncertain lock or mint a new key.
    const platformWrite = effect.run(() =>
      useScopedMutation({
        queryClient,
        scope: computed(() => activeScope.value),
        onDenied,
      }),
    )!;
    const seenKeys: string[] = [];
    let failFirst = true;
    await platformWrite.run('refund:ord-1', { approve: true }, async (_body, key) => {
      seenKeys.push(key);
      if (failFirst) {
        failFirst = false;
        throw new ApiError('network', true);
      }
      return { ok: true };
    });
    expect(platformWrite.uncertain.value).toBe(true);
    activeScope.value = { principalId: 'admin-a', schoolId: 'school-2' };
    expect(platformWrite.uncertain.value).toBe(true);
    const replayedPlatform = await platformWrite.retry();
    expect(replayedPlatform).toEqual({ ok: true });
    expect(seenKeys).toHaveLength(2);
    expect(seenKeys[0]).toBe(seenKeys[1]);

    // 2. School-scoped & account-scoped isolation (pre-send switch, cross-account reset, ABA school-2 -> school-3 -> school-2).
    const write = effect.run(() =>
      useScopedMutation({
        queryClient,
        scope: computed(() => activeScope.value),
        schoolScoped: true,
        onDenied,
      }),
    )!;

    const executed: Array<{ actor: string | null | undefined; rev: number }> = [];
    await write.run(
      'op:secret',
      { rev: 1 },
      async (body) => {
        executed.push({ actor: activeScope.value.principalId, rev: body.rev });
        throw new ApiError('network', true);
      },
      { onSuccess },
    );
    expect(write.uncertain.value).toBe(true);

    // Switch account: uncertain state & error must reset synchronously; retry() must do nothing.
    activeScope.value = { principalId: 'admin-b', schoolId: 'school-2' };
    expect(write.uncertain.value).toBe(false);
    expect(write.error.value).toBe('');
    expect(await write.retry()).toBeUndefined();
    expect(executed).toHaveLength(1);

    // Same-signature run() under admin-b executes admin-b's new payload, never admin-a's old body.
    const nextRes = await write.run('op:secret', { rev: 2 }, async (body) => {
      executed.push({ actor: activeScope.value.principalId, rev: body.rev });
      return { rev: body.rev };
    });
    expect(nextRes).toEqual({ rev: 2 });
    expect(executed).toEqual([
      { actor: 'admin-a', rev: 1 },
      { actor: 'admin-b', rev: 2 },
    ]);

    // In-flight request from admin-b that rejects with 403 after switching to school-3 must NOT fire onDenied/onSuccess.
    let rejectStale!: (reason?: unknown) => void;
    let startedResolve!: () => void;
    const started = new Promise<void>((resolve) => { startedResolve = resolve; });
    const staleRun = write.run(
      'op:stale',
      { rev: 3 },
      () =>
        new Promise<never>((_resolve, reject) => {
          rejectStale = reject;
          startedResolve();
        }),
      { onSuccess },
    );
    await started;
    activeScope.value = { principalId: 'admin-b', schoolId: 'school-3' };
    rejectStale(new ApiError('forbidden', false, 403));
    await staleRun;
    expect(onDenied).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(write.error.value).toBe('');

    // Pre-send scope switch: switching accounts before TanStack runs mutationFn must cancel before invoking send().
    const preSendInvoked = vi.fn(async () => 'should-not-run');
    const preSendPromise = write.run('op:presend', { rev: 4 }, preSendInvoked);
    activeScope.value = { principalId: 'admin-c', schoolId: 'school-3' };
    expect(await preSendPromise).toBeUndefined();
    expect(preSendInvoked).not.toHaveBeenCalled();

    // ABA scope switch (school-3 -> school-4 -> school-3): stale 403 from first visit must NOT fire onDenied or set error.
    let rejectAba!: (reason?: unknown) => void;
    let abaStartedResolve!: () => void;
    const abaStarted = new Promise<void>((resolve) => { abaStartedResolve = resolve; });
    const abaPromise = write.run(
      'op:aba',
      { rev: 5 },
      () =>
        new Promise<never>((_resolve, reject) => {
          rejectAba = reject;
          abaStartedResolve();
        }),
      { onSuccess },
    );
    await abaStarted;
    activeScope.value = { principalId: 'admin-c', schoolId: 'school-4' };
    activeScope.value = { principalId: 'admin-c', schoolId: 'school-3' };
    rejectAba(new ApiError('forbidden', false, 403));
    expect(await abaPromise).toBeUndefined();
    expect(onDenied).not.toHaveBeenCalled();
    expect(onSuccess).not.toHaveBeenCalled();
    expect(write.error.value).toBe('');
    effect.stop();
  });

  it('keeps manual (immediate: false) queries empty while idle even if QueryCache already holds data', async () => {
    const queryClient = createAdminQueryClient();
    const keySingle = ['anon', 'global', 'test', 'manual-single'] as const;
    const keyPaged = ['anon', 'global', 'test', 'manual-paged'] as const;

    // Seed cache as if a previous instance already fetched these keys.
    queryClient.setQueryData(keySingle, 'cached-secret');
    queryClient.setQueryData(keyPaged, {
      pages: [{ items: ['cached-row'], next: 'c2' }],
      pageParams: [''],
    });

    const scope = effectScope();
    const single = scope.run(() =>
      useScopedQuery(
        () => keySingle,
        async () => 'fresh-value',
        { queryClient, immediate: false },
      ),
    )!;
    const paged = scope.run(() =>
      useScopedInfiniteQuery(
        () => keyPaged,
        async () => ({ items: ['fresh-row'], next: '' }),
        { queryClient, immediate: false },
      ),
    )!;

    expect(single.status.value).toBe('idle');
    expect(single.data.value).toBeUndefined();
    expect(paged.status.value).toBe('idle');
    expect(paged.items.value).toEqual([]);
    expect(paged.next.value).toBe('');

    await single.reload();
    await paged.reload();
    expect(single.data.value).toBe('fresh-value');
    expect(paged.items.value).toEqual(['fresh-row']);
    scope.stop();
  });

  it('commits optimistic setter writes on idle manual queries and after clear()', () => {
    const queryClient = createAdminQueryClient();
    const keySingle = ['anon', 'global', 'test', 'optimistic-single'] as const;
    const keyPaged = ['anon', 'global', 'test', 'optimistic-paged'] as const;

    const scope = effectScope();
    const single = scope.run(() =>
      useScopedQuery<{ id: string }>(
        () => keySingle,
        async () => ({ id: 'from-net' }),
        { queryClient, immediate: false },
      ),
    )!;
    const paged = scope.run(() =>
      useScopedInfiniteQuery<{ id: string }>(
        () => keyPaged,
        async () => ({ items: [{ id: 'from-net' }], next: '' }),
        { queryClient, immediate: false },
      ),
    )!;

    single.data.value = { id: '1' };
    expect(single.data.value).toEqual({ id: '1' });
    expect(single.status.value).toBe('ready');

    single.clear();
    expect(single.data.value).toBeUndefined();
    expect(single.status.value).toBe('idle');

    single.data.value = { id: '2' };
    expect(single.data.value).toEqual({ id: '2' });
    expect(single.status.value).toBe('ready');

    paged.clear();
    expect(paged.items.value).toEqual([]);
    expect(paged.status.value).toBe('idle');

    paged.items.value = [{ id: 'row-1' }];
    expect(paged.items.value).toEqual([{ id: 'row-1' }]);
    expect(paged.status.value).toBe('ready');
    scope.stop();
  });
});

describe('scoped query ownership', () => {
  it('keeps authorized data during a structured 403 Guard challenge', async () => {
    const challenge = buildApiError(403, {
      code: 'forbidden',
      subcode: 'challenge_required',
      challenge: {
        nonce: 'fixture-nonce', level: 'L1', provider: 'tencent_captcha',
        captcha_app_id: 'example', category: 'review.read', expires_at: '2030-01-01T00:00:00Z',
      },
    });
    expect(challenge.isChallengeRequired).toBe(true);
    const scope = effectScope();
    const queryClient = createAdminQueryClient();
    const key = ['member', 'school', 'guard'];
    const onDenied = vi.fn();
    queryClient.setQueryData(key, 'authorized');
    const detail = scope.run(() => useScopedQuery(() => key, async () => { throw challenge; },
      { queryClient, keepData: true, onDenied }))!;
    await detail.reload();
    expect(detail.error.value).toBe('challenge_required');
    expect(onDenied).not.toHaveBeenCalled();
    expect(queryClient.getQueryData(key)).toBe('authorized');
    expect(detail.data.value).toBe('authorized');
    scope.stop();
  });

  it('does not replay a cached denial when returning to a previous filter', async () => {
    const scope = effectScope();
    const filter = ref('a');
    const onDenied = vi.fn();
    const load = vi.fn(async () => {
      if (filter.value === 'a') throw new ApiError('forbidden', false, 403);
      return 'allowed';
    });
    const detail = scope.run(() => useScopedQuery(() => ['member', 'school', filter.value], load, { onDenied }))!;
    await detail.reload();
    expect(onDenied).toHaveBeenCalledOnce();
    filter.value = 'b';
    await detail.reload();
    expect(detail.data.value).toBe('allowed');
    filter.value = 'a';
    await nextTick();
    expect(detail.error.value).toBe('forbidden');
    expect(load).toHaveBeenCalledTimes(2);
    expect(onDenied).toHaveBeenCalledOnce();
    await detail.reload();
    expect(onDenied).toHaveBeenCalledTimes(2);
    scope.stop();
  });

  it.each([401, 403])('keeps data on transient reload and background errors until a live %i', async status => {
    const scope = effectScope();
    const queryClient = createAdminQueryClient();
    const key = ['member', 'school', 'detail'];
    const onDenied = vi.fn();
    const denial = new ApiError(status === 401 ? 'unauthenticated' : 'forbidden', false, status);
    const load = vi.fn()
      .mockRejectedValueOnce(new ApiError('network'))
      .mockRejectedValueOnce(new ApiError('unavailable', false, 503))
      .mockRejectedValueOnce(denial);
    queryClient.setQueryData(key, 'authorized');
    const detail = scope.run(() => useScopedQuery(() => key, load, {
      queryClient, immediate: true, staleTime: Infinity, keepData: true, onDenied,
    }))!;
    await detail.reload();
    expect(detail.error.value).toBe('network');
    expect(detail.data.value).toBe('authorized');
    await queryClient.refetchQueries({ queryKey: key });
    expect(detail.error.value).toBe('unavailable');
    expect(detail.data.value).toBe('authorized');
    expect(onDenied).not.toHaveBeenCalled();
    await queryClient.refetchQueries({ queryKey: key });
    expect(detail.error.value).toBe(denial.code);
    expect(detail.data.value).toBeUndefined();
    expect(queryClient.getQueryData(key)).toBeUndefined();
    expect(onDenied).toHaveBeenCalledExactlyOnceWith(denial);
    scope.stop();
  });

  it('notifies each active observer of a shared denial after clearing the cache', async () => {
    const scope = effectScope();
    const queryClient = createAdminQueryClient();
    const key = ['member', 'school', 'shared'];
    const load = vi.fn().mockRejectedValue(new ApiError('forbidden', false, 403));
    const first = vi.fn(() => queryClient.getQueryData(key));
    const second = vi.fn(() => queryClient.getQueryData(key));
    const idle = vi.fn();
    queryClient.setQueryData(key, 'authorized');
    scope.run(() => {
      const options = { queryClient, immediate: true, staleTime: Infinity };
      useScopedQuery(() => key, load, { ...options, onDenied: first });
      useScopedQuery(() => key, load, { ...options, onDenied: second });
      useScopedQuery(() => key, load, { queryClient, onDenied: idle });
    });
    await queryClient.refetchQueries({ queryKey: key });
    expect(load).toHaveBeenCalledOnce();
    for (const callback of [first, second]) {
      expect(callback).toHaveBeenCalledOnce();
      expect(callback).toHaveReturnedWith(undefined);
    }
    expect(idle).not.toHaveBeenCalled();
    scope.stop();
  });

  it('clears only the denied cache entry and preserves the error for retry', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    const key = ['member', 'school', 'detail'];
    const sibling = [...key, 'other'];
    queryClient.setQueryData(sibling, 'other');
    const onDenied = vi.fn(() => queryClient.getQueryData(key));
    const load = vi.fn().mockResolvedValueOnce('private')
      .mockRejectedValueOnce(new ApiError('forbidden', false, 403))
      .mockResolvedValueOnce('fresh');
    const detail = scope.run(() => useScopedQuery(() => key, load, { queryClient, keepData: true, onDenied }))!;
    await detail.reload();
    await detail.reload();
    expect(onDenied).toHaveBeenCalledOnce();
    expect(onDenied).toHaveReturnedWith(undefined);
    expect(detail.error.value).toBe('forbidden');
    expect(queryClient.getQueryData(key)).toBeUndefined();
    expect(queryClient.getQueryData(sibling)).toBe('other');
    await detail.reload();
    expect(detail.data.value).toBe('fresh');
    scope.stop();
  });

  it('drops superseded denials for detail and list requests even when loaders ignore abort', async () => {
    const queryClient = createAdminQueryClient();
    const scope = effectScope();
    const onDenied = vi.fn();
    let rejectStale!: (error: ApiError) => void;
    const stale = new Promise<never>((_, reject) => { rejectStale = reject; });
    const options = { queryClient, onDenied, keepData: true, keepRows: true };
    const detail = scope.run(() => useScopedQuery(() => ['member', 'school', 'detail'],
      vi.fn().mockReturnValueOnce(stale).mockResolvedValue('new'), options))!;
    const list = scope.run(() => useScopedInfiniteQuery(() => ['member', 'school', 'list'],
      vi.fn().mockReturnValueOnce(stale).mockResolvedValue({ items: ['new'], next: '' }), options))!;
    const old = [detail.reload(), list.reload()];
    await Promise.all([detail.reload(), list.reload()]);
    rejectStale(new ApiError('unauthenticated', false, 401));
    await Promise.all(old);
    expect(onDenied).not.toHaveBeenCalled();
    expect(detail.data.value).toBe('new');
    expect(list.items.value).toEqual(['new']);
    scope.stop();
  });

  it('keeps placeholders only across filters of the same principal and school', async () => {
    const scope = effectScope();
    const prefix = ref(['one', 'school']);
    const filter = ref('a');
    const key = () => [...prefix.value, filter.value];
    const detail = scope.run(() => useScopedQuery(key, async () => 'private', { keepData: true }))!;
    const list = scope.run(() => useScopedInfiniteQuery(key, async () => ({ items: ['private'], next: 'p2' }), { keepRows: true }))!;
    await Promise.all([detail.reload(), list.reload()]);
    filter.value = 'b';
    await nextTick();
    expect(detail.data.value).toBe('private');
    expect(list.items.value).toEqual(['private']);
    expect(list.next.value).toBe('');
    for (const next of [['one', 'other'], ['two', 'school']]) {
      prefix.value = next;
      await nextTick();
      expect(detail.data.value).toBeUndefined();
      expect(list.items.value).toEqual([]);
      expect(detail.isPlaceholderData.value).toBe(false);
      expect(list.isPlaceholderData.value).toBe(false);
    }
    scope.stop();
  });

  it.each(['list', 'detail'])('keeps a shared %s request alive when one observer leaves', async (kind) => {
    const client = createAdminQueryClient();
    const one = effectScope();
    const two = effectScope();
    const key = () => ['member', 'school', kind];
    let resolve!: (value: string) => void;
    const pending = new Promise<string>(done => { resolve = done; });
    const observe = () => kind === 'list'
      ? useScopedInfiniteQuery(key, async () => ({ items: [await pending], next: '' }), { queryClient: client, immediate: true })
      : useScopedQuery(key, () => pending, { queryClient: client, immediate: true });
    one.run(observe);
    const remaining = two.run(observe)!;
    one.stop();
    resolve('live');
    try {
      await vi.waitFor(() => expect(remaining.status.value).toBe('ready'));
      expect('items' in remaining ? remaining.items.value[0] : remaining.data.value).toBe('live');
    } finally {
      two.stop();
    }
  });

  it.each([401, 403])('recovers a list after initial failure, failed append and %i without restoring stale rows', async status => {
    const scope = effectScope();
    const denied = vi.fn();
    const request = vi.fn()
      .mockRejectedValueOnce(new ApiError('network'))
      .mockResolvedValueOnce({ items: ['first'], next: 'p2' })
      .mockRejectedValueOnce(new ApiError('network'))
      .mockRejectedValueOnce(new ApiError('forbidden', false, status))
      .mockResolvedValueOnce({ items: ['fresh'], next: '' });
    const queryClient = createAdminQueryClient();
    const key = ['member', 'school', 'list'];
    const page = scope.run(() => useScopedInfiniteQuery(() => key, request, { queryClient, onDenied: denied }))!;
    try {
      await page.reload();
      expect(page.error.value).toBe('network');
      await page.reload();
      await page.loadMore();
      expect(page.items.value).toEqual(['first']);
      expect(page.next.value).toBe('p2');
      await page.loadMore();
      expect(denied).toHaveBeenCalledOnce();
      expect(queryClient.getQueryData(key)).toBeUndefined();
      expect(page.items.value).toEqual([]);
      expect(page.next.value).toBe('');
      await page.reload();
      expect(page.items.value).toEqual(['fresh']);
      expect(request.mock.calls.map(([cursor]) => cursor)).toEqual(['', '', 'p2', 'p2', '']);
    } finally {
      scope.stop();
    }
  });
});
