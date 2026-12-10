import {
  type CustodyBinding,
  type CustodyClient,
  CustodyError,
  type CustodyPage,
  parseCustodyBinding,
} from '@stuhelper/sdk/domains/storage';
import { queryKeys, staleTimes } from '@stuhelper/sdk/query-keys';
import { useMutation as useTanstackMutation, useQueryClient } from '@tanstack/vue-query';
import { computed, getCurrentInstance, inject, nextTick, onScopeDispose, readonly, ref, shallowRef } from 'vue';

import { createAdminQueryClient } from '#/app/queryClient';
import { UNDEFINED_DATA, useScopedQuery } from '#/shared/composables/async';
import { useQueryScope } from '#/shared/query';
import { sessionKey, useCustodyClient } from '#/shared/session';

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
    if (timedOut) throw new CustodyError('network', uncertainOnTimeout);
    return result;
  } catch (failure) {
    if (timedOut) throw new CustodyError('network', uncertainOnTimeout);
    throw failure;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
  }
}

export function useCustody(
  api: Pick<CustodyClient, 'list' | 'resume'> = useCustodyClient(),
) {
  const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;
  const queryClient = resolveClient();
  const scope = useQueryScope();
  const cursor = ref('');
  const recovery = shallowRef<CustodyBinding | null>(null);
  const error = shallowRef<CustodyError['code'] | null>(null);
  const denied = ref(false);
  const disposed = ref(false);
  const foregroundLoading = ref(false);
  let writeController: AbortController | undefined;

  const listKey = computed(() => queryKeys.storage.custody(scope.value, { admin: true, cursor: cursor.value }));

  function failed(failure: CustodyError) {
    error.value = failure.code;
    if (failure.code === 'unauthenticated' || failure.code === 'forbidden') {
      denied.value = true;
      recovery.value = null;
      void queryClient.cancelQueries({ queryKey: listKey.value, exact: true });
      queryClient.setQueryData(listKey.value, UNDEFINED_DATA);
    }
    if (failure.code === 'unauthenticated') session?.invalidate();
  }

  const resumeMutation = useTanstackMutation<CustodyBinding, unknown, CustodyBinding>(
    {
      mutationFn: async (item) => {
        const controller = new AbortController();
        writeController = controller;
        try {
          return await withTimeout(controller.signal, 70_000, true, (signal) => api.resume(item, signal, true));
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

  const pollInterval = computed<false | number | ((query: { state: { data: CustodyPage | undefined; status: string } }) => false | number | undefined)>(() => {
    if (disposed.value || denied.value || recovery.value || resumeMutation.isPending.value || foregroundLoading.value) {
      return false;
    }
    return (query) => {
      const page = query.state.data;
      if (!page || page === (UNDEFINED_DATA as unknown as CustodyPage) || !page.items.some((item) => item.state === 'pending')) {
        return false;
      }
      return 5000;
    };
  });

  const listQuery = useScopedQuery<CustodyPage>(
    (s) => queryKeys.storage.custody(s, { admin: true, cursor: cursor.value }),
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
        failed(error_ instanceof CustodyError ? error_ : new CustodyError('network'));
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

  const data = computed<CustodyPage | null>(() => {
    if (disposed.value || denied.value || foregroundLoading.value) return null;
    return listQuery.data.value ?? null;
  });

  const loading = computed(() => {
    if (disposed.value) return false;
    return foregroundLoading.value || listQuery.status.value === 'loading';
  });

  const sending = computed(() => resumeMutation.isPending.value);

  async function reload(after = cursor.value) {
    if (recovery.value || sending.value || disposed.value) return;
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

  async function submit(item: CustodyBinding) {
    if (loading.value || sending.value || !data.value || disposed.value) return;
    error.value = null;
    recovery.value = item;
    let shouldReload = false;
    try {
      await resumeMutation.mutateAsync(item);
      if (disposed.value) return;
      recovery.value = null;
      shouldReload = true;
    } catch (error_) {
      if (disposed.value) return;
      const failure = error_ instanceof CustodyError ? error_ : new CustodyError('network', true);
      failed(failure);
      if (!failure.uncertain) recovery.value = null;
    }
    if (shouldReload && !error.value) await reload();
  }

  onScopeDispose(() => {
    disposed.value = true;
    writeController?.abort();
    recovery.value = null;
    void queryClient.cancelQueries({ queryKey: listKey.value, exact: true });
  });

  return {
    data: readonly(data),
    loading: readonly(loading),
    sending: readonly(sending),
    error: readonly(error),
    recovery: readonly(recovery),
    reload,
    resume: (item: CustodyBinding) => {
      if (!recovery.value) return submit(parseCustodyBinding(item));
    },
    recover: () => {
      if (recovery.value) return submit(recovery.value);
    },
  };
}
