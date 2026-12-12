import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type QueryClient, type QueryKey, useQuery } from '@tanstack/vue-query';
import { computed, isRef, type MaybeRefOrGetter, toValue, onScopeDispose, readonly, ref, type Ref, watch } from 'vue';

import { ApiError, errorCode } from '../api/errors';
import { useQueryScope } from '../query';
import { type AsyncOptions, claimFetchToken, isCurrentFetchToken, isDeniedError, type LoadStatus, resolveQueryClient, UNDEFINED_DATA } from './request';

export interface ScopedQueryOptions<T = unknown> extends AsyncOptions {
  /** Keep showing previous data while refreshing or switching keys within the same scope. Default `false` (strict admin revocation safety). */
  keepData?: boolean;
  /** Whether to fetch automatically on mount or when the key changes. Default `false` (explicit `reload()`). */
  immediate?: boolean;
  /** Optional reactive enable gate (combined with `immediate`). */
  enabled?: MaybeRefOrGetter<boolean>;
  /** TanStack Query `staleTime` in ms. Defaults to `0` for admin freshness unless explicitly tuned. */
  staleTime?: number;
  /** TanStack Query `gcTime` in ms. */
  gcTime?: number;
  /** Optional polling interval (or callback, or reactive Ref of one) managed natively by TanStack Vue Query. */
  refetchInterval?:
    | ((query: { state: { data: T | undefined; status: string } }) => false | number | undefined)
    | false
    | number
    | Readonly<Ref<((query: { state: { data: T | undefined; status: string } }) => false | number | undefined) | false | number>>;
  /** Whether refetchInterval continues when the tab is hidden (default false). */
  refetchIntervalInBackground?: boolean;
  /** Disable TanStack structural sharing for non-plain objects such as Blobs or PDFDocumentProxy. */
  structuralSharing?: boolean;
  /** Explicit QueryClient (primarily for isolated unit tests). */
  queryClient?: QueryClient;
}

export interface ScopedQueryResult<T> {
  data: Ref<T | undefined>;
  status: Readonly<Ref<LoadStatus>>;
  error: Readonly<Ref<string>>;
  isFetching: Readonly<Ref<boolean>>;
  isPlaceholderData: Readonly<Ref<boolean>>;
  reload: () => Promise<void>;
  clear: () => void;
}

/**
 * TanStack Vue Query backed single-resource loader scoped to `(actorPrincipalId, effectiveSchoolId)`.
 * Enforces strict permission-revocation clearing, per-Query fetch ownership tokens, and atomic teardown.
 */
export function useScopedQuery<T>(
  key: (scope: QueryScope) => QueryKey,
  loader: (signal: AbortSignal) => Promise<T>,
  options: ScopedQueryOptions<T> = {},
): ScopedQueryResult<T> {
  const queryClient = resolveQueryClient(options.queryClient);
  const scope = useQueryScope();
  const keepData = options.keepData ?? false;
  const immediate = options.immediate ?? false;
  let disposed = false;

  const hasLoaded = ref(immediate);
  const cleared = ref(false);
  const reloadingFresh = ref(false);
  let lastRealScope = '';

  const activeKey = computed<QueryKey>(() => key(scope.value));
  const activeKeyScope = computed(() => {
    const k = activeKey.value;
    return `${String(k[0] ?? '')}::${String(k[1] ?? '')}`;
  });
  const isEnabled = computed(() => {
    if (disposed || cleared.value || !immediate) return false;
    return options.enabled !== undefined ? Boolean(toValue(options.enabled)) : true;
  });

  const queryOptions = computed(() => {
    const currentKey = activeKey.value;
    const currentScopePrefix = activeKeyScope.value;
    return {
      queryKey: currentKey,
      enabled: isEnabled.value,
      staleTime: options.staleTime ?? 0,
      gcTime: options.gcTime ?? 5 * 60_000,
      shallow: true as const,
      ...(options.structuralSharing !== undefined
        ? { structuralSharing: options.structuralSharing }
        : {}),
      retry: false as const,
      refetchOnWindowFocus: false as const,
      ...(options.refetchInterval !== undefined
        ? { refetchInterval: (isRef(options.refetchInterval) ? options.refetchInterval.value : options.refetchInterval) as never }
        : {}),
      ...(options.refetchIntervalInBackground !== undefined
        ? { refetchIntervalInBackground: options.refetchIntervalInBackground }
        : {}),
      placeholderData: (keepData
        ? (prev: T | typeof UNDEFINED_DATA | undefined) => {
            if (prev === undefined || prev === UNDEFINED_DATA) return undefined;
            return lastRealScope === currentScopePrefix ? prev : undefined;
          }
        : undefined) as never,
      queryFn: async ({ signal }: { signal: AbortSignal }): Promise<T | typeof UNDEFINED_DATA> => {
        const originQuery = queryClient.getQueryCache().find({ queryKey: currentKey, exact: true });
        const token = claimFetchToken(originQuery);
        try {
          const result = await loader(signal);
          if (signal.aborted || !isCurrentFetchToken(queryClient, currentKey, originQuery, token)) {
            throw new ApiError('cancelled');
          }
          lastRealScope = currentScopePrefix;
          return result === undefined ? UNDEFINED_DATA : result;
        } catch (failure) {
          if (
            !signal.aborted &&
            isCurrentFetchToken(queryClient, currentKey, originQuery, token) &&
            isDeniedError(failure)
          ) {
            queryClient.setQueryData(currentKey, UNDEFINED_DATA);
            if (!disposed) options.onDenied?.(failure);
          }
          throw failure;
        }
      },
    };
  });

  const query = useQuery<T | typeof UNDEFINED_DATA, unknown>(queryOptions, queryClient);

  // Vue Query aborts the fetch when the last observer leaves. A sibling
  // observing this key must still receive its result after we unmount.
  onScopeDispose(() => { disposed = true; });

  const data = computed<T | undefined>({
    get() {
      if (cleared.value || !hasLoaded.value) return undefined;
      if (!keepData && (reloadingFresh.value || query.fetchStatus.value === 'fetching')) {
        return undefined;
      }
      if (query.isError.value) return undefined;
      if (query.isPlaceholderData.value && lastRealScope !== activeKeyScope.value) {
        return undefined;
      }
      const raw = query.data.value;
      return raw === UNDEFINED_DATA ? undefined : (raw as T | undefined);
    },
    set(next) {
      if (disposed) return;
      const currentKey = activeKey.value;
      if (next === undefined) {
        queryClient.setQueryData<T | typeof UNDEFINED_DATA>(currentKey, UNDEFINED_DATA);
        return;
      }
      cleared.value = false;
      hasLoaded.value = true;
      reloadingFresh.value = false;
      lastRealScope = activeKeyScope.value;
      queryClient.setQueryData<T | typeof UNDEFINED_DATA>(currentKey, next);
    },
  });

  const status = computed<LoadStatus>(() => {
    if (cleared.value || !hasLoaded.value) return 'idle';
    if (reloadingFresh.value || query.fetchStatus.value === 'fetching') return 'loading';
    if (query.isError.value) return 'error';
    if (query.status.value === 'success') return 'ready';
    return 'idle';
  });

  const error = computed<string>(() => {
    if (cleared.value || !hasLoaded.value || reloadingFresh.value || query.fetchStatus.value === 'fetching') return '';
    return query.isError.value ? errorCode(query.error.value) : '';
  });

  const isFetching = computed(() => !cleared.value && (reloadingFresh.value || query.fetchStatus.value === 'fetching'));
  const isPlaceholderData = computed(() => !cleared.value && Boolean(query.isPlaceholderData.value));

  let reloadSeq = 0;

  async function reload() {
    if (disposed) return;
    const mySeq = ++reloadSeq;
    cleared.value = false;
    hasLoaded.value = true;
    if (!keepData) reloadingFresh.value = true;
    const currentKey = activeKey.value;
    const existing = queryClient.getQueryCache().find({ queryKey: currentKey, exact: true });
    if (existing) {
      claimFetchToken(existing);
      void existing.cancel({ silent: true });
      if (!keepData) {
        queryClient.setQueryData(currentKey, UNDEFINED_DATA);
      }
    }
    try {
      await query.refetch({ cancelRefetch: true });
    } catch {
      // Errors are captured on query.error.
    } finally {
      if (mySeq === reloadSeq) {
        reloadingFresh.value = false;
      }
    }
  }

  function clear() {
    reloadSeq++;
    reloadingFresh.value = false;
    cleared.value = true;
    if (!immediate) hasLoaded.value = false;
    const currentKey = activeKey.value;
    const existing = queryClient.getQueryCache().find({ queryKey: currentKey, exact: true });
    if (existing) {
      claimFetchToken(existing);
      void existing.cancel({ silent: true });
      queryClient.setQueryData<T | typeof UNDEFINED_DATA>(currentKey, UNDEFINED_DATA);
    }
  }

  watch(activeKey, () => {
    if (!immediate) {
      reloadingFresh.value = false;
    }
  });

  watch(
    () => scope.value.schoolId,
    (nextSchool, prevSchool) => {
      if (
        !immediate &&
        !disposed &&
        hasLoaded.value &&
        !cleared.value &&
        nextSchool !== prevSchool &&
        activeKey.value[1] === (nextSchool ?? 'global') &&
        queryClient.getQueryState(activeKey.value)?.fetchStatus !== 'fetching'
      ) {
        void reload();
      }
    },
    { flush: 'post' },
  );

  return {
    data,
    status: readonly(status),
    error: readonly(error),
    isFetching: readonly(isFetching),
    isPlaceholderData: readonly(isPlaceholderData),
    reload,
    clear,
  };
}
