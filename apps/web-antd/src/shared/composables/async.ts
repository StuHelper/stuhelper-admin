import { onScopeDispose, readonly, ref, type Ref, shallowRef } from 'vue';

import { ApiError, errorCode } from '../api/errors';
import { Mutation, type MutationOptions } from '../api/mutation';

export type LoadStatus = 'error' | 'idle' | 'loading' | 'ready';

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

/**
 * Load one value. A new load cancels the previous one, and both a new load and
 * a failure clear the old value so revoked data never stays on screen.
 */
export function useAsync<T>(
  loader: (signal: AbortSignal) => Promise<T>,
  options?: AsyncOptions,
) {
  const data = shallowRef<T>();
  const status = ref<LoadStatus>('idle');
  const error = ref('');
  const request = useLatestRequest();

  async function reload() {
    const { signal, isCurrent } = request.start();
    status.value = 'loading';
    error.value = '';
    data.value = undefined;
    try {
      const value = await loader(signal);
      if (!isCurrent()) return;
      data.value = value;
      status.value = 'ready';
    } catch (error_) {
      if (!isCurrent()) return;
      error.value = errorCode(error_);
      status.value = 'error';
      if (isDeniedError(error_)) options?.onDenied?.(error_);
    }
  }

  function clear() {
    request.clear();
    data.value = undefined;
    error.value = '';
    status.value = 'idle';
  }

  return {
    data,
    status: readonly(status),
    error: readonly(error),
    reload,
    clear,
  };
}

export interface PageResult<T> {
  items: T[];
  next: string;
}

/**
 * Cursor pagination that appends pages. Reloading starts again from the first
 * page; a failed "load more" keeps the rows that were already shown unless
 * access was revoked.
 */
export function usePaged<T>(
  loader: (cursor: string, signal: AbortSignal) => Promise<PageResult<T>>,
  options?: AsyncOptions,
) {
  const items = shallowRef<T[]>([]);
  const next = ref('');
  const status = ref<LoadStatus>('idle');
  const error = ref('');
  const appending = ref(false);
  const request = useLatestRequest();

  async function load(cursor: string) {
    const { signal, isCurrent } = request.start();
    status.value = 'loading';
    error.value = '';
    appending.value = cursor !== '';
    if (!cursor) {
      items.value = [];
      next.value = '';
    }
    try {
      const page = await loader(cursor, signal);
      if (!isCurrent()) return;
      items.value = cursor ? [...items.value, ...page.items] : page.items;
      // A repeated cursor would loop forever; stop instead.
      next.value = page.next && page.next !== cursor ? page.next : '';
      status.value = 'ready';
    } catch (error_) {
      if (!isCurrent()) return;
      error.value = errorCode(error_);
      status.value = 'error';
      if (isDeniedError(error_)) {
        items.value = [];
        next.value = '';
        options?.onDenied?.(error_);
      }
    } finally {
      if (isCurrent()) appending.value = false;
    }
  }

  function clear() {
    request.clear();
    items.value = [];
    next.value = '';
    error.value = '';
    status.value = 'idle';
    appending.value = false;
  }

  return {
    items,
    next: readonly(next),
    status: readonly(status),
    error: readonly(error),
    appending: readonly(appending),
    reload: () => load(''),
    loadMore: () => (next.value ? load(next.value) : Promise.resolve()),
    clear,
  };
}

export interface ActionState {
  busy: Readonly<Ref<boolean>>;
  error: Readonly<Ref<string>>;
  uncertain: Readonly<Ref<boolean>>;
}

/**
 * Run user-initiated writes. Each instance owns one Mutation: after a lost
 * response only the original request can be retried, and the form stays locked.
 */
export function useMutation(options?: AsyncOptions & MutationOptions) {
  const mutation = new Mutation(options);
  const busy = ref(false);
  const error = ref('');
  const uncertain = ref(false);

  async function settle<R>(work: () => Promise<R>): Promise<R | undefined> {
    if (busy.value) return undefined;
    busy.value = true;
    error.value = '';
    try {
      return await work();
    } catch (error_) {
      error.value = errorCode(error_);
      if (isDeniedError(error_)) options?.onDenied?.(error_);
      return undefined;
    } finally {
      busy.value = false;
      uncertain.value = mutation.uncertain;
    }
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
    ) => settle(() => mutation.run(signature, body, send)),
    retry: () => settle(() => mutation.retry()),
    dismiss: () => {
      if (!mutation.uncertain) error.value = '';
    },
  };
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
