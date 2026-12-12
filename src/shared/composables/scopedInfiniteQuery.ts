import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type QueryClient, type QueryKey, type InfiniteData, useInfiniteQuery } from '@tanstack/vue-query';
import { computed, type MaybeRefOrGetter, toValue, onScopeDispose, readonly, ref, type Ref, watch } from 'vue';

import { ApiError, errorCode } from '../api/errors';
import { useQueryScope } from '../query';
import { type AsyncOptions, claimFetchToken, isCurrentFetchToken, isDeniedError, type LoadStatus, resolveQueryClient } from './request';

export interface PageResult<T> {
  items: T[];
  next: string;
}

export interface ScopedInfiniteQueryOptions extends AsyncOptions {
  /** Keep showing previous rows while reloading or switching filters in the same scope. Default `false`. */
  keepRows?: boolean;
  /** Whether to fetch automatically on mount or when the key changes. Default `false`. */
  immediate?: boolean;
  /** Optional reactive enable gate. */
  enabled?: MaybeRefOrGetter<boolean>;
  /** TanStack Query `staleTime` in ms. */
  staleTime?: number;
  /** TanStack Query `gcTime` in ms. */
  gcTime?: number;
  /** Disable TanStack structural sharing for non-plain objects such as Blobs or PDFDocumentProxy. */
  structuralSharing?: boolean;
  /** Explicit QueryClient (primarily for isolated unit tests). */
  queryClient?: QueryClient;
}

export interface ScopedInfiniteQueryResult<T, P extends PageResult<T> = PageResult<T>> {
  items: Ref<T[]>;
  pages: Readonly<Ref<readonly P[]>>;
  next: Readonly<Ref<string>>;
  status: Readonly<Ref<LoadStatus>>;
  error: Readonly<Ref<string>>;
  appending: Readonly<Ref<boolean>>;
  isFetching: Readonly<Ref<boolean>>;
  isPlaceholderData: Readonly<Ref<boolean>>;
  reload: () => Promise<void>;
  loadMore: () => Promise<void>;
  retry: () => Promise<void>;
  clear: () => void;
}

function updatePagesPreservingCursors<T, P extends PageResult<T>>(
  current: InfiniteData<P, string> | undefined,
  nextItems: T[],
): InfiniteData<P, string> {
  if (!current || current.pages.length === 0) {
    return {
      pages: [{ items: nextItems, next: '' } as P],
      pageParams: [''],
    };
  }
  const pages: P[] = [];
  let offset = 0;
  for (let i = 0; i < current.pages.length; i++) {
    const orig = current.pages[i]!;
    const isLast = i === current.pages.length - 1;
    const slice = isLast
      ? nextItems.slice(offset)
      : nextItems.slice(offset, offset + orig.items.length);
    offset += slice.length;
    pages.push({ ...orig, items: slice });
  }
  return {
    pages,
    pageParams: [...current.pageParams],
  };
}

/**
 * TanStack Vue Query backed cursor pagination scoped to `(actorPrincipalId, effectiveSchoolId)`.
 * Keeps shown rows when a subsequent page fails with a transient error, and immediately clears
 * private rows and invokes `onDenied` when access is revoked (401/403).
 */
export function useScopedInfiniteQuery<T, P extends PageResult<T> = PageResult<T>>(
  key: (scope: QueryScope) => QueryKey,
  loader: (cursor: string, signal: AbortSignal) => Promise<P & { items: T[] }>,
  options: ScopedInfiniteQueryOptions = {},
): ScopedInfiniteQueryResult<T, P> {
  const queryClient = resolveQueryClient(options.queryClient);
  const scope = useQueryScope();
  const keepRows = options.keepRows ?? false;
  const immediate = options.immediate ?? false;
  let disposed = false;

  const hasLoaded = ref(immediate);
  const cleared = ref(false);
  const reloadingFresh = ref(false);
  const appendingLocal = ref(false);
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
      initialPageParam: '',
      enabled: isEnabled.value,
      staleTime: options.staleTime ?? 0,
      gcTime: options.gcTime ?? 5 * 60_000,
      shallow: true as const,
      ...(options.structuralSharing !== undefined
        ? { structuralSharing: options.structuralSharing }
        : {}),
      retry: false as const,
      refetchOnWindowFocus: false as const,
      getNextPageParam: (lastPage: P, _pages: P[], _param: string, pageParams: string[]) =>
        lastPage.next && !pageParams.includes(lastPage.next) ? lastPage.next : undefined,
      placeholderData: (keepRows
        ? (prev: InfiniteData<P, string> | undefined) => {
            if (!prev) return undefined;
            return lastRealScope === currentScopePrefix ? prev : undefined;
          }
        : undefined) as never,
      queryFn: async ({ pageParam, signal }: { pageParam: string; signal: AbortSignal }): Promise<P> => {
        const originQuery = queryClient.getQueryCache().find({ queryKey: currentKey, exact: true });
        const token = claimFetchToken(originQuery);
        try {
          const page = await loader(pageParam, signal);
          if (signal.aborted || !isCurrentFetchToken(queryClient, currentKey, originQuery, token)) {
            throw new ApiError('cancelled');
          }
          lastRealScope = currentScopePrefix;
          return page;
        } catch (failure) {
          if (
            !signal.aborted &&
            isCurrentFetchToken(queryClient, currentKey, originQuery, token) &&
            isDeniedError(failure)
          ) {
            queryClient.setQueryData<InfiniteData<P, string>>(currentKey, {
              pages: [],
              pageParams: [''],
            });
            if (!disposed) options.onDenied?.(failure);
          }
          throw failure;
        }
      },
    };
  });

  const query = useInfiniteQuery<P, unknown, InfiniteData<P, string>, QueryKey, string>(
    queryOptions,
    queryClient,
  );

  // Vue Query aborts the fetch when the last observer leaves. A sibling
  // observing this key must still receive its result after we unmount.
  onScopeDispose(() => { disposed = true; });

  const visiblePages = computed<readonly P[]>(() => {
    if (cleared.value || !hasLoaded.value) return [];
    if (!keepRows && reloadingFresh.value) return [];
    if (query.isPlaceholderData.value && lastRealScope !== activeKeyScope.value) return [];
    return query.data.value?.pages ?? [];
  });

  const items = computed<T[]>({
    get() {
      const result: T[] = [];
      for (const page of visiblePages.value) {
        result.push(...page.items);
      }
      return result;
    },
    set(nextItems) {
      if (disposed || query.isPlaceholderData.value) return;
      cleared.value = false;
      hasLoaded.value = true;
      reloadingFresh.value = false;
      lastRealScope = activeKeyScope.value;
      queryClient.setQueryData<InfiniteData<P, string>>(activeKey.value, (current) =>
        updatePagesPreservingCursors(current, nextItems),
      );
    },
  });

  const next = computed<string>(() => {
    if (
      cleared.value ||
      !hasLoaded.value ||
      (!keepRows && reloadingFresh.value) ||
      query.isPlaceholderData.value
    ) {
      return '';
    }
    return query.hasNextPage.value ? query.data.value?.pages.at(-1)?.next ?? '' : '';
  });

  const appending = computed(
    () => !cleared.value && (appendingLocal.value || query.isFetchingNextPage.value),
  );

  const status = computed<LoadStatus>(() => {
    if (cleared.value || !hasLoaded.value) return 'idle';
    if (reloadingFresh.value || appendingLocal.value || query.fetchStatus.value === 'fetching') {
      return 'loading';
    }
    if (query.isError.value) return 'error';
    if (query.status.value === 'success') return 'ready';
    return 'idle';
  });

  const error = computed<string>(() => {
    if (
      cleared.value ||
      !hasLoaded.value ||
      reloadingFresh.value ||
      appendingLocal.value ||
      query.fetchStatus.value === 'fetching'
    ) {
      return '';
    }
    return query.isError.value ? errorCode(query.error.value) : '';
  });

  const isFetching = computed(
    () =>
      !cleared.value &&
      (reloadingFresh.value || appendingLocal.value || query.fetchStatus.value === 'fetching'),
  );
  const isPlaceholderData = computed(() => !cleared.value && Boolean(query.isPlaceholderData.value));

  let opSeq = 0;

  async function reload() {
    if (disposed) return;
    const mySeq = ++opSeq;
    cleared.value = false;
    hasLoaded.value = true;
    appendingLocal.value = false;
    if (!keepRows) reloadingFresh.value = true;
    const currentKey = activeKey.value;
    const existing = queryClient.getQueryCache().find({ queryKey: currentKey, exact: true });
    if (existing) {
      claimFetchToken(existing);
      void existing.cancel({ silent: true });
    }
    if (!keepRows) {
      queryClient.removeQueries({ queryKey: currentKey, exact: true });
    } else {
      queryClient.setQueryData<InfiniteData<P, string>>(currentKey, (current) => {
        if (!current || current.pages.length <= 1) return current;
        return {
          pages: [current.pages[0]!],
          pageParams: [current.pageParams[0] ?? ''],
        };
      });
    }
    try {
      await query.refetch({ cancelRefetch: true });
    } catch {
      // Errors are captured on query.error.
    } finally {
      if (mySeq === opSeq) {
        reloadingFresh.value = false;
      }
    }
  }

  async function loadMore() {
    if (disposed || cleared.value || !next.value || isFetching.value) return;
    const mySeq = ++opSeq;
    appendingLocal.value = true;
    try {
      await query.fetchNextPage({ cancelRefetch: false });
    } catch {
      // Errors are captured on query.error.
    } finally {
      if (mySeq === opSeq) {
        appendingLocal.value = false;
      }
    }
  }

  function clear() {
    opSeq++;
    reloadingFresh.value = false;
    appendingLocal.value = false;
    cleared.value = true;
    if (!immediate) hasLoaded.value = false;
    const currentKey = activeKey.value;
    const existing = queryClient.getQueryCache().find({ queryKey: currentKey, exact: true });
    if (existing) {
      claimFetchToken(existing);
      void existing.cancel({ silent: true });
      queryClient.setQueryData<InfiniteData<P, string>>(currentKey, { pages: [], pageParams: [] });
    }
  }

  watch(activeKey, () => {
    if (!immediate) {
      reloadingFresh.value = false;
      appendingLocal.value = false;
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
    items,
    pages: visiblePages,
    next: readonly(next),
    status: readonly(status),
    error: readonly(error),
    appending: readonly(appending),
    isFetching: readonly(isFetching),
    isPlaceholderData: readonly(isPlaceholderData),
    reload,
    loadMore,
    retry: () => query.isFetchNextPageError.value && next.value ? loadMore() : reload(),
    clear,
  };
}
