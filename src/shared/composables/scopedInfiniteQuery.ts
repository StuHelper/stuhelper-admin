import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type InfiniteData, type QueryKey, useInfiniteQuery } from '@tanstack/vue-query';
import { computed, type Ref } from 'vue';

import { type ScopedReadOptions, type ScopedReadResult, useScopedRead } from './request';

export interface PageResult<T> {
  items: T[];
  next: string;
}

export interface ScopedInfiniteQueryOptions extends ScopedReadOptions {
  keepRows?: boolean;
}

export interface ScopedInfiniteQueryResult<T, P extends PageResult<T> = PageResult<T>> extends ScopedReadResult {
  items: Ref<T[]>;
  pages: Readonly<Ref<readonly P[]>>;
  next: Readonly<Ref<string>>;
  appending: Readonly<Ref<boolean>>;
  loadMore: () => Promise<void>;
  retry: () => Promise<void>;
}

export function useScopedInfiniteQuery<T, P extends PageResult<T> = PageResult<T>>(
  key: (scope: QueryScope) => QueryKey,
  loader: (cursor: string, signal: AbortSignal) => Promise<P & { items: T[] }>,
  options: ScopedInfiniteQueryOptions = {},
): ScopedInfiniteQueryResult<T, P> {
  const read = useScopedRead(key, options, options.keepRows);
  const query = useInfiniteQuery<P, unknown, InfiniteData<P, string>, QueryKey, string>(() => ({
    ...read.queryOptions.value,
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => loader(pageParam, signal),
    getNextPageParam: (last, _, _param, cursors) =>
      last.next && !cursors.includes(last.next) ? last.next : undefined,
  }), read.client);

  const state = read.observe(query, () => {
    // A refresh starts at the first page, even when previous rows are kept.
    read.client.setQueryData<InfiniteData<P, string>>(read.queryKey.value, current =>
      current && current.pages.length > 1
        ? { pages: current.pages.slice(0, 1), pageParams: [''] }
        : current,
    );
  });
  const pages = computed(() => read.active.value ? query.data.value?.pages ?? [] : []);
  const items = computed<T[]>({
    get: () => pages.value.flatMap(page => page.items),
    set(rows) {
      if (read.owner?.active === false || query.isPlaceholderData.value) return;
      read.active.value = true;
      read.client.setQueryData<InfiniteData<P, string>>(read.queryKey.value, current => {
        if (!current?.pages.length) return { pages: [{ items: rows, next: '' } as P], pageParams: [''] };
        // Keep server cursors and page metadata when updating rows optimistically.
        let offset = 0;
        const pages = current.pages.map((page, index) => {
          const start = offset;
          offset += page.items.length;
          return { ...page, items: rows.slice(start, index === current.pages.length - 1 ? undefined : offset) };
        });
        return { ...current, pages };
      });
    },
  });
  const next = computed(() => query.hasNextPage.value && !query.isPlaceholderData.value
    ? pages.value.at(-1)?.next ?? '' : '');

  async function loadMore() {
    if (read.owner?.active === false || !next.value || query.isFetching.value) return;
    await query.fetchNextPage({ cancelRefetch: false });
  }

  return {
    ...state, items, pages, next, loadMore,
    appending: computed(() => read.active.value && query.isFetchingNextPage.value),
    retry: () => query.isFetchNextPageError.value && next.value ? loadMore() : state.reload(),
  };
}
