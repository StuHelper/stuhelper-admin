import {
  type Contribution,
  type ContributionClient,
  ContributionError,
  type Operation,
  type Page,
} from '@stuhelper/sdk/domains/storage';
import { queryKeys, staleTimes } from '@stuhelper/sdk/query-keys';
import { useMutation as useTanstackMutation, useQueryClient } from '@tanstack/vue-query';
import { computed, getCurrentInstance, inject, nextTick, onScopeDispose, readonly, ref, shallowRef } from 'vue';

import { createAdminQueryClient } from '#/app/queryClient';
import { UNDEFINED_DATA, useScopedQuery } from '#/shared/composables/async';
import { useQueryScope } from '#/shared/query';
import { sessionKey, useSdk } from '#/shared/session';

type Retry = Extract<Operation, { kind: 'retry' }>;

const changing = (item: Contribution) =>
  item.state !== 'blocked' && item.state !== 'exited' && (item.state !== item.desired_state || item.applied_revision < item.control_revision);

function resolveClient() {
  if (getCurrentInstance()) {
    try {
      return useQueryClient();
    } catch {
      // Isolated unit test without VueQueryPlugin.
    }
  }
  return createAdminQueryClient();
}

async function withTimeout<T>(
  parent: AbortSignal | undefined,
  ms: number,
  uncertainOnTimeout: boolean,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener('abort', onParentAbort, { once: true });
  }
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, ms);
  try {
    const result = await run(controller.signal);
    if (timedOut) throw new ContributionError('network', uncertainOnTimeout);
    return result;
  } catch (failure) {
    if (timedOut) throw new ContributionError('network', uncertainOnTimeout);
    throw failure;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
  }
}

export function useContributions(
  api: Pick<ContributionClient, 'execute' | 'list'> = useSdk({ schoolScoped: false }).storage.contributions,
) {
  const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;
  const queryClient = resolveClient();
  const scope = useQueryScope();
  const cursor = ref('');
  const pending = shallowRef<null | Retry>(null);
  const error = shallowRef<ContributionError['code'] | null>(null);
  const completed = shallowRef(false);
  const uncertain = shallowRef(false);
  const denied = ref(false);
  const disposed = ref(false);
  const foregroundLoading = ref(false);
  let writeController: AbortController | undefined;

  const listKey = computed(() => queryKeys.storage.contributions(scope.value, { admin: true, cursor: cursor.value }));

  const executeMutation = useTanstackMutation<void, unknown, Retry>(
    {
      mutationFn: async (operation) => {
        const controller = new AbortController();
        writeController = controller;
        try {
          await withTimeout(controller.signal, 10_000, true, (signal) => api.execute(operation, signal));
        } finally {
          if (writeController === controller) writeController = undefined;
        }
      },
      retry: false,
      gcTime: 0,
      networkMode: 'always',
    },
    queryClient,
  );

  const pollInterval = computed<false | number | ((query: { state: { data: Page | undefined; status: string } }) => false | number | undefined)>(() => {
    if (disposed.value || denied.value || pending.value || executeMutation.isPending.value || foregroundLoading.value) {
      return false;
    }
    return (query) => {
      const page = query.state.data;
      if (!page || page === (UNDEFINED_DATA as unknown as Page) || !page.items.some(changing)) {
        return false;
      }
      return 5000;
    };
  });

  const listQuery = useScopedQuery<Page>(
    (s) => queryKeys.storage.contributions(s, { admin: true, cursor: cursor.value }),
    async (signal) => {
      try {
        const page = await withTimeout(signal, 10_000, false, (s) => api.list(s, cursor.value, true));
        if (!signal.aborted && !disposed.value) {
          error.value = null;
          denied.value = false;
        }
        return page;
      } catch (error_) {
        if (signal.aborted || disposed.value) throw error_;
        const code = error_ instanceof ContributionError ? error_.code : 'network';
        error.value = code;
        if (code === 'unauthenticated' || code === 'forbidden') denied.value = true;
        if (code === 'unauthenticated') session?.invalidate();
        throw error_;
      }
    },
    {
      immediate: true,
      staleTime: staleTimes.sensitive,
      refetchInterval: pollInterval,
      queryClient,
    },
  );

  const data = computed<null | Page>(() => {
    if (disposed.value || denied.value || foregroundLoading.value) return null;
    return listQuery.data.value ?? null;
  });

  const loading = computed(() => {
    if (disposed.value) return false;
    return foregroundLoading.value || listQuery.status.value === 'loading';
  });

  const sending = computed(() => executeMutation.isPending.value);

  async function reload(after = cursor.value) {
    if (pending.value || sending.value || disposed.value) return;
    const prevKey = listKey.value;
    const keyChanged = after !== cursor.value;
    void queryClient.cancelQueries({ queryKey: prevKey, exact: true });
    foregroundLoading.value = true;
    denied.value = false;
    error.value = null;
    cursor.value = after;
    try {
      if (keyChanged) {
        await nextTick();
        const live = queryClient.getQueryCache().find({ queryKey: listKey.value, exact: true });
        if (live && live.state.fetchStatus === 'fetching') {
          await live.promise?.catch(() => undefined);
          return;
        }
      }
      await listQuery.reload();
    } finally {
      if (!disposed.value) foregroundLoading.value = false;
    }
  }

  function prepare(id: string, revision: number) {
    if (!data.value || pending.value || loading.value) return;
    pending.value = { kind: 'retry', id, body: { revision }, key: crypto.randomUUID() };
    completed.value = false;
    error.value = null;
  }

  function cancel() {
    if (!sending.value && !uncertain.value) pending.value = null;
  }

  async function submit() {
    const operation = pending.value;
    if (!operation || sending.value || disposed.value) return;
    error.value = null;
    let shouldReload = false;
    try {
      await executeMutation.mutateAsync(operation);
      if (disposed.value) return;
      pending.value = null;
      uncertain.value = false;
      completed.value = true;
      shouldReload = true;
    } catch (error_) {
      if (disposed.value) return;
      const failure = error_ instanceof ContributionError ? error_ : new ContributionError('network', true);
      error.value = failure.code;
      uncertain.value = failure.uncertain;
      if (!failure.uncertain) pending.value = null;
      if (failure.code === 'unauthenticated' || failure.code === 'forbidden') {
        denied.value = true;
        void queryClient.cancelQueries({ queryKey: listKey.value, exact: true });
        queryClient.setQueryData(listKey.value, UNDEFINED_DATA);
      }
      if (failure.code === 'unauthenticated') session?.invalidate();
    }
    if (shouldReload) await reload('');
  }

  onScopeDispose(() => {
    disposed.value = true;
    writeController?.abort();
    pending.value = null;
    void queryClient.cancelQueries({ queryKey: listKey.value, exact: true });
  });

  return {
    data: readonly(data),
    loading: readonly(loading),
    sending: readonly(sending),
    error: readonly(error),
    pending: readonly(pending),
    uncertain: readonly(uncertain),
    completed: readonly(completed),
    reload,
    prepare,
    cancel,
    submit,
    next: () => reload(data.value?.next_cursor),
    first: () => reload(''),
  };
}
