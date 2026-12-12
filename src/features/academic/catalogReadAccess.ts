import { computed, inject } from 'vue';
import { useScopedQuery } from '#/shared/composables/async';
import { navigationKey } from '#/shared/navigation';
import { useHttp, useSession } from '#/shared/session';
import { loadSchoolCandidates } from '#/shared/ui/admin-candidates';

/** A resource or verification grant alone does not confer catalog maintenance permission. */
export function useCatalogReadAccess() {
  const session = useSession();
  const http = useHttp();
  const navigation = inject(navigationKey, undefined);
  const administrator = computed(() => !!session.session.value?.administrator);
  const scoped = useScopedQuery(
    scope => [scope.principalId ?? 'anon', 'actor', 'academic', 'ScopedCampus', 'candidates', 'catalog.maintain'],
    signal => loadSchoolCandidates(http, 'catalog.maintain', signal),
    { immediate: true, enabled: () => !administrator.value && (navigation?.canShow('/catalog') ?? true) },
  );
  function canMaintain(school: string) {
    return administrator.value || !!scoped.data.value?.items.some(item => item.value === school);
  }
  return { canMaintain, loading: scoped.isFetching };
}
