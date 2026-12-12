import { computed, inject, ref, watch } from 'vue';
import { isDeniedCode } from '#/shared/api/errors';
import { useScopedQuery } from '#/shared/composables/async';
import { useQueryScope } from '#/shared/query';
import { useSchoolScope } from '#/shared/school-scope';
import { shellStateKey } from '#/shared/shell-state';
import type { School, VerificationApi } from './api';

export function useVerificationSchool(api: VerificationApi) {
  const scope = useQueryScope();
  const shell = inject(shellStateKey, undefined);
  const { schoolId: urlSchool } = useSchoolScope();
  const schools = ref<School[]>([]);
  const schoolId = ref('');
  const schoolDirectory = useScopedQuery(
    (scope) => [scope.principalId ?? 'anon', scope.schoolId ?? 'global', 'verification', 'schools'],
    async (signal) => {
      await api.consoleAccess(signal);
      const page = await api.list('School', '/api/v1/verification/schools', { limit: 100, signal });
      return page.items;
    },
    { immediate: true },
  );
  const accessError = schoolDirectory.error;
  const access = computed(() => {
    if (accessError.value) return isDeniedCode(accessError.value) ? 'denied' : 'error';
    return schoolDirectory.data.value ? 'allowed' : 'checking';
  });

  // The URL may point beyond the first page. Never silently substitute another school.
  watch(schoolDirectory.data, (items) => {
    schools.value = items ?? [];
    schoolId.value = items ? scope.value.schoolId || items[0]?.id || '' : '';
  }, { immediate: true });

  function selectSchool(school: School) {
    if (shell) shell.knownSchools.value[school.id] = school.name;
    urlSchool.value = school.id;
  }

  return { schoolDirectory, access, accessError, schools, schoolId, selectSchool };
}
