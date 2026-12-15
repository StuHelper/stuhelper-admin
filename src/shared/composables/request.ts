import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type QueryClient, type QueryKey, useQueryClient, type UseQueryReturnType } from '@tanstack/vue-query';
import { computed, getCurrentInstance, getCurrentScope, type MaybeRefOrGetter, onScopeDispose, readonly, ref, type Ref, toValue, watch } from 'vue';

import { createAdminQueryClient, isDeniedError } from '#/app/queryClient';
import { type ApiError, errorCode } from '../api/errors';
import { useQueryScope } from '../query';

export { isDeniedError };
export type LoadStatus = 'error' | 'idle' | 'loading' | 'ready';

export function resolveQueryClient(explicit?: QueryClient): QueryClient {
  if (explicit) return explicit;
  if (getCurrentInstance()) return useQueryClient();
  return createAdminQueryClient();
}

export interface AsyncOptions {
  /** Invoked when a request fails due to authentication or authorization loss (401/403). */
  onDenied?: (cause: ApiError) => void;
}

export interface ScopedReadOptions extends AsyncOptions {
  /** Manual reads stay idle until reload() or an optimistic write. */
  immediate?: boolean;
  enabled?: MaybeRefOrGetter<boolean>;
  staleTime?: number;
  gcTime?: number;
  structuralSharing?: boolean;
  queryClient?: QueryClient;
}

export interface ScopedReadResult {
  status: Readonly<Ref<LoadStatus>>;
  error: Readonly<Ref<string>>;
  isFetching: Readonly<Ref<boolean>>;
  isPlaceholderData: Readonly<Ref<boolean>>;
  reload: () => Promise<void>;
  clear: () => void;
}

type ReadObserver = Pick<UseQueryReturnType<unknown, unknown>,
  'isFetching' | 'isPlaceholderData' | 'status' | 'error' | 'refetch'>;

export function useScopedRead(key: (scope: QueryScope) => QueryKey, options: ScopedReadOptions, keep = false) {
  const client = resolveQueryClient(options.queryClient);
  const scope = useQueryScope();
  const owner = getCurrentScope();
  const active = ref(options.immediate ?? false);
  const queryKey = computed(() => key(scope.value));
  const current = () => client.getQueryCache().find({ queryKey: queryKey.value });

  const queryOptions = computed(() => {
    const [principal, school] = queryKey.value;
    function placeholderData<T>(previous: T, source?: { queryKey: QueryKey; queryHash: string }) {
      if (!source || source.queryKey[0] !== principal || source.queryKey[1] !== school) return;
      // A scope reset can remove the previous query while its observer is still mounted.
      if (client.getQueryCache().get(source.queryHash) === source) return previous;
    }
    return {
      queryKey: queryKey.value,
      meta: options.onDenied ? {
        onDenied(cause: ApiError) {
          if (active.value) options.onDenied?.(cause);
        },
      } : undefined,
      enabled: !!options.immediate && active.value && (toValue(options.enabled) ?? true),
      staleTime: options.staleTime ?? 0,
      gcTime: options.gcTime ?? 5 * 60_000,
      shallow: true as const,
      structuralSharing: options.structuralSharing,
      placeholderData: keep ? placeholderData : undefined,
    };
  });

  function observe(query: ReadObserver, prepareReload?: () => void) {
    const status = computed<LoadStatus>(() => {
      if (!active.value) return 'idle';
      if (query.isFetching.value) return 'loading';
      if (query.status.value === 'success') return 'ready';
      return query.status.value === 'error' ? 'error' : 'idle';
    });
    const error = computed(() => status.value === 'error' ? errorCode(query.error.value) : '');

    async function reload() {
      if (owner?.active === false) return;
      // refetch normally shares an unfinished first load. Explicit reload replaces it.
      if (keep) {
        void client.cancelQueries({ queryKey: queryKey.value, exact: true });
        prepareReload?.();
      } else {
        current()?.reset();
      }
      active.value = true;
      await query.refetch();
    }

    function clear() {
      active.value = false;
      current()?.reset();
    }

    if (!options.immediate) {
      watch(() => scope.value.schoolId, school => {
        if (active.value && queryKey.value[1] === (school ?? 'global') && !query.isFetching.value) {
          void reload();
        }
      }, { flush: 'post' });
    }

    return {
      status, error, reload, clear,
      isFetching: computed(() => active.value && query.isFetching.value),
      isPlaceholderData: computed(() => active.value && query.isPlaceholderData.value),
    };
  }

  return { client, queryKey, queryOptions, owner, active, observe };
}

/** Invalidate obsolete work even when a loader ignores its abort signal. */
export function useLatestRequest() {
  let current: AbortController | undefined;

  function clear() {
    const previous = current;
    current = undefined;
    previous?.abort();
  }

  function start() {
    const previous = current;
    const controller = new AbortController();
    current = controller;
    previous?.abort();
    return {
      signal: controller.signal,
      isCurrent: () => !controller.signal.aborted,
    };
  }

  onScopeDispose(clear);
  return { start, clear };
}

export interface ReadRequest {
  signal: AbortSignal;
  isCurrent: () => boolean;
}

/** Track an explicitly started read such as a download. */
export function useTask(options?: AsyncOptions) {
  const busy = ref(false);
  const error = ref('');
  const request = useLatestRequest();

  async function run<T>(work: (request: ReadRequest) => Promise<T>): Promise<T | undefined> {
    if (busy.value) return undefined;
    const read = request.start();
    busy.value = true;
    error.value = '';
    try {
      const value = await work(read);
      return read.isCurrent() ? value : undefined;
    } catch (error_) {
      if (!read.isCurrent()) return undefined;
      error.value = errorCode(error_);
      if (isDeniedError(error_)) options?.onDenied?.(error_);
      return undefined;
    } finally {
      if (read.isCurrent()) busy.value = false;
    }
  }

  function clear() {
    request.clear();
    busy.value = false;
    error.value = '';
  }

  return { busy: readonly(busy), error: readonly(error), run, clear };
}
