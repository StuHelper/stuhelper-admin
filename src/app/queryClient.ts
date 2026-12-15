import { clearScopeQueries, resetAccountCache, type QueryScope } from '@stuhelper/sdk/query-keys';
import { QueryCache, QueryClient } from '@tanstack/vue-query';
import { watch, type Ref } from 'vue';

import { ApiError } from '#/shared/api/errors';

declare module '@tanstack/vue-query' {
  interface Register {
    queryMeta: { onDenied?: (cause: ApiError) => void };
  }
}

export function isDeniedError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.denied;
}

export function createAdminQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache({
      onError(error, query) {
        if (!isDeniedError(error) || query.state.error !== error) return;
        if (query.state.data !== undefined) {
          query.setState({ data: undefined, dataUpdatedAt: 0 });
        }
        // Only live fetch failures reach this hook. A shared query can have several listeners.
        for (const observer of query.observers.slice()) {
          observer.options.meta?.onDenied?.(error);
        }
      },
    }),
    defaultOptions: {
      queries: {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: 15_000,
        gcTime: 5 * 60_000,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

/**
 * Watches (principalId, schoolId) and atomically clears cached queries whenever the
 * signed-in principal logs out, switches accounts, or changes the active school scope.
 */
export function bindAdminQueryScope(
  queryClient: QueryClient,
  principalId: Ref<string | undefined>,
  schoolId: Ref<string | undefined>,
  onReset?: () => void,
) {
  return watch(
    [principalId, schoolId],
    ([nextPrincipal, nextSchool], [prevPrincipal, prevSchool]) => {
      if (prevPrincipal !== nextPrincipal) {
        onReset?.();
        resetAccountCache(queryClient);
        return;
      }
      if (prevSchool !== nextSchool && prevPrincipal) {
        onReset?.();
        const previousScope: QueryScope = {
          principalId: prevPrincipal,
          schoolId: prevSchool || undefined,
        };
        clearScopeQueries(queryClient, previousScope);
      }
    },
    { flush: 'sync' },
  );
}
