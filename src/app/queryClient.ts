import { clearScopeQueries, resetAccountCache, type QueryScope } from '@stuhelper/sdk/query-keys';
import { QueryClient } from '@tanstack/vue-query';
import { watch, type Ref } from 'vue';

export function createAdminQueryClient(): QueryClient {
  return new QueryClient({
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
