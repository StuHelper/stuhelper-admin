import type { QueryScope } from '@stuhelper/sdk/query-keys';
import type { QueryKey } from '@tanstack/vue-query';
import { ref } from 'vue';

import type { PageResult, ScopedInfiniteQueryOptions } from './async';
import { useScopedInfiniteQuery } from './async';

let searchInstanceSeq = 0;

export interface PagedSearchOptions<Query> extends ScopedInfiniteQueryOptions {
  /** Optional explicit TanStack Query key factory scoped by `(principalId, schoolId)` and submitted query. */
  key?: (scope: QueryScope, query: Query) => QueryKey;
}

/** Capture search inputs when submitted so a cursor always belongs to that query. */
export function usePagedSearch<Query, Item>(
  readQuery: () => Query,
  load: (query: Query, after: string, signal: AbortSignal) => Promise<PageResult<Item>>,
  options?: PagedSearchOptions<Query>,
) {
  const instanceId = ++searchInstanceSeq;
  const submitted = ref<Query>(readQuery());
  const page = useScopedInfiniteQuery<Item>(
    (scope) =>
      options?.key
        ? options.key(scope, submitted.value as Query)
        : [scope.principalId ?? 'anon', scope.schoolId ?? 'global', 'paged-search', instanceId, submitted.value],
    (after, signal) => load(submitted.value as Query, after, signal),
    options,
  );
  return {
    ...page,
    search() {
      submitted.value = readQuery();
      return page.reload();
    },
  };
}
