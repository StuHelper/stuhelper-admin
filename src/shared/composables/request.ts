import { type QueryClient, type QueryKey, useQueryClient } from '@tanstack/vue-query';
import { getCurrentInstance, onScopeDispose, readonly, ref } from 'vue';

import { createAdminQueryClient } from '#/app/queryClient';
import { ApiError, errorCode } from '../api/errors';

export type LoadStatus = 'error' | 'idle' | 'loading' | 'ready';

/** Internal sentinel allowing `useScopedQuery` loaders to resolve to `undefined` or wipe denied data without TanStack Query v5 ignoring `undefined`. */
export const UNDEFINED_DATA = Symbol('admin_scoped_query_undefined');

// Bind per-fetch ownership tokens directly to live Query instances via WeakMap so GC, sign-out,
// and school switches automatically reclaim entries without retaining query key strings.
const fetchTokensByQuery = new WeakMap<object, number>();
let globalFetchSeq = 0;

export function claimFetchToken(queryInstance: object | undefined): number {
  const token = ++globalFetchSeq;
  if (queryInstance) fetchTokensByQuery.set(queryInstance, token);
  return token;
}

export function isCurrentFetchToken(
  queryClient: QueryClient,
  queryKey: QueryKey,
  originQuery: object | undefined,
  token: number,
): boolean {
  if (!originQuery) return false;
  const liveQuery = queryClient.getQueryCache().find({ queryKey, exact: true });
  return liveQuery === originQuery && fetchTokensByQuery.get(originQuery) === token;
}

export function resolveQueryClient(explicit?: QueryClient): QueryClient {
  if (explicit) return explicit;
  if (getCurrentInstance()) return useQueryClient();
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
