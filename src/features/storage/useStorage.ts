import type { DeepReadonly } from 'vue';

import type { InstanceCommand, InstanceHealth, JobFailure, Operation, Operations } from './api';

import { scopedKey, staleTimes } from '@stuhelper/sdk/query-keys';
import { useMutation as useTanstackMutation, useQueryClient } from '@tanstack/vue-query';
import { computed, getCurrentInstance, inject, nextTick, onScopeDispose, readonly, ref, shallowRef } from 'vue';

import { createAdminQueryClient } from '#/app/queryClient';
import { useHostFetch } from '#/shared/api/transport';
import { UNDEFINED_DATA, useScopedQuery } from '#/shared/composables/async';
import { useQueryScope } from '#/shared/query';
import { sessionKey } from '#/shared/session';

import { storageAPI, StorageError } from './api';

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
    if (timedOut) throw new StorageError('network', uncertainOnTimeout);
    return result;
  } catch (failure) {
    if (timedOut) throw new StorageError('network', uncertainOnTimeout);
    throw failure;
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener('abort', onParentAbort);
  }
}

export function useStorage(api = storageAPI(useHostFetch())) {
  const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;
  const queryClient = resolveClient();
  const scope = useQueryScope();
  const after = ref('');
  const failuresAfter = ref('');
  const error = shallowRef<null | StorageError['code']>(null);
  const pending = shallowRef<null | Operation>(null);
  const uncertain = shallowRef(false);
  const completed = shallowRef(false);
  const denied = ref(false);
  const disposed = ref(false);
  const foregroundLoading = ref(false);
  let writeController: AbortController | undefined;

  const queryKey = computed(() =>
    scopedKey(scope.value, 'storage', 'operations', {
      after: after.value,
      failuresAfter: failuresAfter.value,
    }),
  );

  const opsQuery = useScopedQuery<Operations>(
    (s) => scopedKey(s, 'storage', 'operations', { after: after.value, failuresAfter: failuresAfter.value }),
    async (signal) => {
      try {
        const result = await withTimeout(signal, 10_000, false, (s) => api.read(s, after.value, failuresAfter.value));
        if (!signal.aborted && !disposed.value) {
          error.value = null;
          denied.value = false;
        }
        return result;
      } catch (failure) {
        if (signal.aborted || disposed.value) throw failure;
        const code = failure instanceof StorageError ? failure.code : 'network';
        error.value = code;
        if (code === 'unauthenticated' || code === 'forbidden') denied.value = true;
        if (code === 'unauthenticated') session?.invalidate();
        throw failure;
      }
    },
    {
      immediate: true,
      staleTime: staleTimes.sensitive,
      queryClient,
    },
  );

  const executeMutation = useTanstackMutation<void, unknown, Operation>(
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

  const data = computed<null | Operations>(() => {
    if (disposed.value || denied.value || foregroundLoading.value) return null;
    return opsQuery.data.value ?? null;
  });

  const loading = computed(() => {
    if (disposed.value) return false;
    return foregroundLoading.value || opsQuery.status.value === 'loading';
  });

  const sending = computed(() => executeMutation.isPending.value);

  async function reload(objectCursor = after.value, failureCursor = failuresAfter.value) {
    if (sending.value || pending.value || disposed.value) return;
    const prevKey = queryKey.value;
    const keyChanged = objectCursor !== after.value || failureCursor !== failuresAfter.value;
    void queryClient.cancelQueries({ queryKey: prevKey, exact: true });
    foregroundLoading.value = true;
    denied.value = false;
    error.value = null;
    after.value = objectCursor;
    failuresAfter.value = failureCursor;
    try {
      if (keyChanged) {
        await nextTick();
        const live = queryClient.getQueryCache().find({ queryKey: queryKey.value, exact: true });
        if (live && live.state.fetchStatus === 'fetching') {
          await live.promise?.catch(() => undefined);
          return;
        }
      }
      await opsQuery.reload();
    } finally {
      if (!disposed.value) foregroundLoading.value = false;
    }
  }

  function prepareInstance(instance: DeepReadonly<InstanceHealth>, action: InstanceCommand['action'], value?: number) {
    if (!data.value || pending.value || loading.value) return false;
    const body: InstanceCommand = { revision: instance.revision, action };
    if (action === 'quota') {
      if (value === undefined || !Number.isSafeInteger(value) || value < instance.used_bytes + instance.reserved_bytes) return false;
      body.limit_bytes = value;
    }
    if (action === 'fallback_alert') body.alert_percent = value;
    error.value = null;
    completed.value = false;
    pending.value = { kind: 'instance', id: instance.id, body, key: crypto.randomUUID() };
    return true;
  }

  function prepareJob(job: JobFailure) {
    if (!data.value || pending.value || loading.value) return;
    error.value = null;
    completed.value = false;
    pending.value = { kind: 'job', id: job.id, objectId: job.object_id, generation: job.generation, key: crypto.randomUUID() };
  }

  function cancel() {
    if (!sending.value && !uncertain.value) pending.value = null;
  }

  async function submit() {
    const operation = pending.value;
    if (!operation || sending.value || disposed.value) return;
    error.value = null;
    let refresh = false;
    try {
      await executeMutation.mutateAsync(operation);
      if (disposed.value) return;
      pending.value = null;
      uncertain.value = false;
      completed.value = true;
      refresh = true;
    } catch (error_) {
      if (disposed.value) return;
      const failure = error_ instanceof StorageError ? error_ : new StorageError('network', true);
      error.value = failure.code;
      uncertain.value = failure.uncertain;
      if (!failure.uncertain) pending.value = null;
      if (failure.code === 'unauthenticated') session?.invalidate();
      if (failure.code === 'unauthenticated' || failure.code === 'forbidden') {
        denied.value = true;
        void queryClient.cancelQueries({ queryKey: queryKey.value, exact: true });
        queryClient.setQueryData(queryKey.value, UNDEFINED_DATA);
      }
    }
    if (refresh) await reload();
  }

  async function saveFallbackAlert(instance: DeepReadonly<InstanceHealth>, percent?: number) {
    if (percent === undefined || percent === instance.alert_percent) return;
    if (prepareInstance(instance, 'fallback_alert', percent)) await submit();
  }

  onScopeDispose(() => {
    disposed.value = true;
    writeController?.abort();
    pending.value = null;
    void queryClient.cancelQueries({ queryKey: queryKey.value, exact: true });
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
    prepareInstance,
    prepareJob,
    saveFallbackAlert,
    cancel,
    submit,
    nextObjects: () => reload(data.value?.next_cursor),
    nextFailures: () => reload(after.value, data.value?.failures_next_cursor),
    firstPage: () => reload('', ''),
  };
}
