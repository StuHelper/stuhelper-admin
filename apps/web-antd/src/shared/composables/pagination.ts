import type { AsyncOptions, PageResult } from './async';

import { usePaged } from './async';

/** Capture search inputs when submitted so a cursor always belongs to that query. */
export function usePagedSearch<Query, Item>(
  readQuery: () => Query,
  load: (query: Query, after: string, signal: AbortSignal) => Promise<PageResult<Item>>,
  options?: AsyncOptions,
) {
  let submitted = readQuery();
  const page = usePaged((after, signal) => load(submitted, after, signal), options);
  return {
    ...page,
    search() {
      submitted = readQuery();
      return page.reload();
    },
  };
}
