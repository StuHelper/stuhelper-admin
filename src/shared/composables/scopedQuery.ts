import type { QueryScope } from '@stuhelper/sdk/query-keys';
import { type QueryKey, useQuery } from '@tanstack/vue-query';
import { computed, type Ref, unref } from 'vue';

import { type ScopedReadOptions, type ScopedReadResult, useScopedRead } from './request';

type PollInterval<T> = false | number |
  ((query: { state: { data: T | undefined; status: string } }) => false | number | undefined);

export interface ScopedQueryOptions<T = unknown> extends ScopedReadOptions {
  keepData?: boolean;
  refetchInterval?: PollInterval<T> | Readonly<Ref<PollInterval<T>>>;
  refetchIntervalInBackground?: boolean;
}

export interface ScopedQueryResult<T> extends ScopedReadResult {
  data: Ref<T | undefined>;
}

export function useScopedQuery<T extends NonNullable<unknown> | null>(
  key: (scope: QueryScope) => QueryKey,
  loader: (signal: AbortSignal) => Promise<T>,
  options: ScopedQueryOptions<T> = {},
): ScopedQueryResult<T> {
  const read = useScopedRead(key, options, options.keepData);
  const query = useQuery<T, unknown>(() => ({
    ...read.queryOptions.value,
    queryFn: ({ signal }) => loader(signal),
    refetchInterval: unref(options.refetchInterval),
    refetchIntervalInBackground: options.refetchIntervalInBackground,
  }), read.client);
  const state = read.observe(query);
  const data = computed<T | undefined>({
    get() {
      if (!read.active.value) return undefined;
      if (!options.keepData && query.isFetching.value) return undefined;
      return query.data.value;
    },
    set(next) {
      if (read.owner?.active === false) return;
      if (next === undefined) return state.clear();
      read.active.value = true;
      read.client.setQueryData<T>(read.queryKey.value, next);
    },
  });

  return { ...state, data };
}
