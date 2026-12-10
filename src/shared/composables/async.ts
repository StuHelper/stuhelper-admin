import { staleTimes, type QueryScope } from '@stuhelper/sdk/query-keys';
import {
  type InfiniteData,
  type QueryClient,
  type QueryKey,
  useInfiniteQuery,
  useMutation as useTanstackMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/vue-query';
import {
  computed,
  type ComputedRef,
  getCurrentInstance,
  isRef,
  type MaybeRefOrGetter,
  onScopeDispose,
  readonly,
  ref,
  type Ref,
  toValue,
  watch,
} from 'vue';

import { createAdminQueryClient } from '#/app/queryClient';
import { ApiError, errorCode } from '../api/errors';
import { Mutation, type MutationOptions } from '../api/mutation';
import { formatScopeKey, useQueryScope } from '../query';

export type LoadStatus = 'error' | 'idle' | 'loading' | 'ready';

/** Internal sentinel allowing `useScopedQuery` loaders to resolve to `undefined` or wipe denied data without TanStack Query v5 ignoring `undefined`. */
export const UNDEFINED_DATA = Symbol('admin_scoped_query_undefined');

// Bind per-fetch ownership tokens directly to live Query instances via WeakMap so GC, sign-out,
// and school switches automatically reclaim entries without retaining query key strings.
const fetchTokensByQuery = new WeakMap<object, number>();
let globalFetchSeq = 0;

function claimFetchToken(queryInstance: object | undefined): number {
  const token = ++globalFetchSeq;
  if (queryInstance) fetchTokensByQuery.set(queryInstance, token);
  return token;
}

function isCurrentFetchToken(
  queryClient: QueryClient,
  queryKey: QueryKey,
  originQuery: object | undefined,
  token: number,
): boolean {
  if (!originQuery) return false;
  const liveQuery = queryClient.getQueryCache().find({ queryKey, exact: true });
  return liveQuery === originQuery && fetchTokensByQuery.get(originQuery) === token;
}

function resolveQueryClient(explicit?: QueryClient): QueryClient {
  if (explicit) return explicit;
  if (getCurrentInstance()) {
    try {
      return useQueryClient();
    } catch {
      // Isolated unit test without VueQueryPlugin.
    }
  }
  return createAdminQueryClient();
}

export interface AsyncOptions {
  /** Invoked when a request fails due to authentication or authorization loss (401/403). */
  onDenied?: (cause: ApiError) => void;
}

export function isDeniedError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    (error.denied || error.status === 401 || error.status === 403)
  );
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
            options.onDenied?.(failure);
          }
          throw failure;
        }
      },
    };
  });

  const query = useQuery<T | typeof UNDEFINED_DATA, unknown>(queryOptions, queryClient);

  onScopeDispose(() => {
    disposed = true;
    const existing = queryClient.getQueryCache().find({ queryKey: activeKey.value, exact: true });
    if (existing) {
      claimFetchToken(existing);
      void existing.cancel({ silent: true });
    }
  });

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
        query.fetchStatus.value !== 'fetching'
      ) {
        void reload();
      }
    },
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
      getNextPageParam: (lastPage: P, _allPages: P[], lastPageParam: string) => {
        const candidate = lastPage.next;
        return candidate && candidate !== lastPageParam ? candidate : undefined;
      },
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
            options.onDenied?.(failure);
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

  onScopeDispose(() => {
    disposed = true;
    const existing = queryClient.getQueryCache().find({ queryKey: activeKey.value, exact: true });
    if (existing) {
      claimFetchToken(existing);
      void existing.cancel({ silent: true });
    }
  });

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
    const pageList = query.data.value?.pages;
    const pageParams = query.data.value?.pageParams;
    if (!pageList || pageList.length === 0) return '';
    const lastPage = pageList[pageList.length - 1]!;
    const lastParam = pageParams?.[pageList.length - 1] ?? '';
    return lastPage.next && lastPage.next !== lastParam ? lastPage.next : '';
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
    if (disposed || cleared.value || !next.value) return;
    const mySeq = ++opSeq;
    appendingLocal.value = true;
    try {
      await query.fetchNextPage({ cancelRefetch: true });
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
        query.fetchStatus.value !== 'fetching'
      ) {
        void reload();
      }
    },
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
    clear,
  };
}

export interface ActionState {
  busy: Readonly<Ref<boolean>>;
  error: Readonly<Ref<string>>;
  uncertain: Readonly<Ref<boolean>>;
}

export interface ScopedMutationOptions extends AsyncOptions, MutationOptions {
  /** Query keys to invalidate after a successful mutation, evaluated against the originating scope. */
  invalidateKeys?: (scope: QueryScope) => QueryKey[];
  /** Optional success hook evaluated with the originating scope. */
  onSuccess?: (scope: QueryScope) => void;
  /** Explicit QueryClient (primarily for isolated unit tests). */
  queryClient?: QueryClient;
  /** Explicit reactive scope (primarily for isolated unit tests). */
  scope?: ComputedRef<QueryScope>;
  /**
   * When true, changing `schoolId` without unmounting also invalidates in-flight/uncertain state.
   * Defaults to `false` so platform-wide mutations (e.g. billing refunds) retain their uncertain
   * idempotency lock if the header school filter changes; school-scoped workbenches unmount via
   * `<ScopedCampusContext :key="school">` and cancel through `onScopeDispose`.
   */
  schoolScoped?: boolean;
}

/**
 * TanStack Vue Query backed idempotent mutation lock with per-call isolation, same-signature
 * replay preservation, and strict `onDenied` / scope protection.
 */
export function useScopedMutation(options: ScopedMutationOptions = {}) {
  const queryClient = resolveQueryClient(options.queryClient);
  const scope = options.scope ?? useQueryScope();
  let mutation = new Mutation(options);
  const busy = ref(false);
  const error = ref('');
  const uncertain = ref(false);
  let disposed = false;
  let callSeq = 0;
  let activeCallId = 0;
  let scopeGeneration = 0;

  interface PendingCall {
    signature?: string;
    work?: () => Promise<unknown>;
    onSuccess?: (scope: QueryScope) => void;
    originScope: QueryScope;
    originGen: number;
    mutation: Mutation;
    hadUncertainBefore: boolean;
    result?: unknown;
  }
  const calls = new Map<number, PendingCall>();
  let uncertainHook:
    | {
        signature?: string;
        onSuccess?: (scope: QueryScope) => void;
        originScope: QueryScope;
        originGen: number;
      }
    | undefined;

  const activeScopeKey = computed(() =>
    options.schoolScoped ? formatScopeKey(scope.value) : (scope.value.principalId ?? 'anon'),
  );

  watch(
    activeScopeKey,
    (nextKey, prevKey) => {
      if (prevKey !== undefined && nextKey !== prevKey) {
        // Switching accounts or schools detaches any pending uncertain retry and invalidates in-flight calls (even across ABA A->B->A).
        scopeGeneration++;
        mutation = new Mutation(options);
        activeCallId = 0;
        uncertainHook = undefined;
        busy.value = false;
        uncertain.value = false;
        error.value = '';
      }
    },
    { flush: 'sync' },
  );

  const runner = useTanstackMutation<void, unknown, { callId: number; originScope: QueryScope; originGen: number }>(
    {
      mutationFn: async ({ callId }) => {
        const call = calls.get(callId);
        const fn = call?.work;
        if (call) call.work = undefined;
        if (
          !fn ||
          disposed ||
          call.originGen !== scopeGeneration ||
          call.mutation !== mutation ||
          callId !== activeCallId
        ) {
          throw new ApiError('cancelled');
        }
        call.result = await fn();
      },
      retry: false,
      gcTime: 0,
      networkMode: 'always',
      onSuccess: (_data, { callId, originScope, originGen }) => {
        const call = calls.get(callId);
        const effectiveScope = call?.originScope ?? originScope;
        const callHook = call?.onSuccess;
        if (call) call.onSuccess = undefined;
        const sameGen =
          call !== undefined &&
          call.originGen === scopeGeneration &&
          call.mutation === mutation &&
          originGen === scopeGeneration;
        if (sameGen) {
          uncertainHook = undefined;
          if (!disposed) {
            uncertain.value = mutation.uncertain;
          }
          callHook?.(effectiveScope);
          options.onSuccess?.(effectiveScope);
        }
        const keys = options.invalidateKeys?.(effectiveScope) ?? [];
        for (const queryKey of keys) {
          void queryClient.invalidateQueries({ queryKey });
        }
      },
      onError: (failure, { callId, originGen }) => {
        const call = calls.get(callId);
        const sameGen =
          call !== undefined &&
          call.originGen === scopeGeneration &&
          call.mutation === mutation &&
          originGen === scopeGeneration;
        if (!sameGen) {
          // A late failure from a prior account/school (including ABA A->B->A) must never overwrite active state or fire onDenied.
          return;
        }
        if (mutation.uncertain) {
          if (call && !call.hadUncertainBefore) {
            uncertainHook = {
              signature: call.signature,
              onSuccess: call.onSuccess,
              originScope: call.originScope,
              originGen: call.originGen,
            };
          }
        } else {
          uncertainHook = undefined;
        }
        if (!disposed) {
          error.value = errorCode(failure);
          uncertain.value = mutation.uncertain;
          if (isDeniedError(failure)) options.onDenied?.(failure);
        }
      },
    },
    queryClient,
  );

  onScopeDispose(() => {
    disposed = true;
    scopeGeneration++;
    activeCallId = 0;
    for (const call of calls.values()) {
      call.work = undefined;
      call.result = undefined;
    }
    uncertainHook = undefined;
    runner.reset();
  });

  async function settle<R>(
    work: (activeMutation: Mutation) => Promise<R>,
    callOnSuccess?: (scope: QueryScope) => void,
    replaySignature?: string,
    isExplicitRetry = false,
  ): Promise<R | undefined> {
    if (disposed || busy.value) return undefined;
    const currentScope: QueryScope = { ...scope.value };
    const currentScopeStr = options.schoolScoped
      ? formatScopeKey(currentScope)
      : (currentScope.principalId ?? 'anon');
    const hadUncertainBefore = mutation.uncertain;
    const isReplay =
      hadUncertainBefore &&
      uncertainHook !== undefined &&
      (isExplicitRetry || (replaySignature !== undefined && uncertainHook.signature === replaySignature));
    const hookScopeStr = uncertainHook
      ? (options.schoolScoped
          ? formatScopeKey(uncertainHook.originScope)
          : (uncertainHook.originScope.principalId ?? 'anon'))
      : '';
    if (
      isReplay &&
      uncertainHook &&
      (uncertainHook.originGen !== scopeGeneration || hookScopeStr !== currentScopeStr)
    ) {
      // Never replay an uncertain command across a different account, school, or generation.
      scopeGeneration++;
      mutation = new Mutation(options);
      uncertainHook = undefined;
      uncertain.value = false;
      error.value = '';
      return undefined;
    }
    if (isExplicitRetry && !mutation.uncertain) {
      return undefined;
    }
    busy.value = true;
    error.value = '';
    const originScope: QueryScope =
      isReplay && uncertainHook ? { ...uncertainHook.originScope } : currentScope;
    const originGen = scopeGeneration;
    const effectiveHook = isReplay ? uncertainHook?.onSuccess : callOnSuccess;
    const callId = ++callSeq;
    activeCallId = callId;
    const activeMutation = mutation;
    calls.set(callId, {
      signature: replaySignature,
      work: () => work(activeMutation),
      onSuccess: effectiveHook,
      originScope,
      originGen,
      mutation: activeMutation,
      hadUncertainBefore,
    });
    let output: R | undefined;
    try {
      await runner.mutateAsync({ callId, originScope, originGen });
      const finished = calls.get(callId);
      if (!disposed && originGen === scopeGeneration && mutation === activeMutation) {
        output = finished?.result as R | undefined;
      }
    } catch (failure) {
      if (!disposed && originGen === scopeGeneration && mutation === activeMutation) {
        error.value = errorCode(failure);
      }
      output = undefined;
    } finally {
      calls.delete(callId);
      if (!disposed) {
        if (originGen === scopeGeneration && mutation === activeMutation) {
          uncertain.value = mutation.uncertain;
        }
        if (activeCallId === callId) {
          activeCallId = 0;
          busy.value = false;
        }
      }
    }
    return output;
  }

  return {
    busy: readonly(busy),
    error: readonly(error),
    uncertain: readonly(uncertain),
    /** Resolves to the result, or undefined when the write failed (see `error`). */
    run: <B, R>(
      signature: string,
      body: B,
      send: (body: B, key: string) => Promise<R>,
      runOptions?: { onSuccess?: (scope: QueryScope) => void },
    ) => settle((m) => m.run(signature, body, send), runOptions?.onSuccess, signature, false),
    retry: () => settle((m) => m.retry(), undefined, undefined, true),
    dismiss: () => {
      if (!mutation.uncertain) error.value = '';
    },
  };
}

/**
 * Run user-initiated writes backed by TanStack Vue Query `useMutation` + `Idempotency-Key` retry lock.
 */
export function useMutation(options: ScopedMutationOptions = {}) {
  return useScopedMutation(options);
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

export { staleTimes };
