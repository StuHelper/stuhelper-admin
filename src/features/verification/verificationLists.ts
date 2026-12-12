import type { UserMatch } from '#/features/information-query/api';
import type { Application, Job, RemovalRequest, Schemas, School, Suggestion, VerificationApi } from './api';
import { computed, shallowRef, type Ref } from 'vue';
import { errorCode, type ApiError } from '#/shared/api/errors';
import { useQueryScope } from '#/shared/query';
import { useScopedInfiniteQuery, useScopedQuery } from '#/shared/composables/async';

export type Tab =
  | 'configuration'
  | 'credentials'
  | 'jobs'
  | 'requests'
  | 'reviews'
  | 'suggestions';

export const applicationStates: Application['state'][] = ['pending_review', 'supplement_required', 'approved', 'rejected', 'in_progress', 'expired', 'deleted'];

const blankSchool = (id: string): School => ({
  id,
  name: '',
  enabled: false,
  methods: [],
  notice_version: 'v1',
  opening_date: '',
  newcomer_days: 90,
  school_data_recheck_days: 0,
  email_domain: '',
  material_types: ['student_card', 'admission_letter'],
  revision: 0,
});

export function useVerificationLists(
  api: VerificationApi,
  tab: Ref<Tab>,
  schoolId: Ref<string>,
  schools: Ref<School[]>,
  deniedList: (cause: ApiError) => void,
) {
  const applications = useScopedInfiniteQuery<Application>(
    (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'verification', schoolId.value, 'applications'], (after, signal) =>
      schoolId.value
        ? api.list('Application', `/api/v1/admin/verification/schools/${encodeURIComponent(schoolId.value)}/applications`, { after, signal })
        : Promise.resolve({ items: [], next: '' }),
    { onDenied: deniedList },
  );
  const removals = useScopedInfiniteQuery<RemovalRequest>(
    (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'verification', schoolId.value, 'removals'], (after, signal) =>
      schoolId.value
        ? api.list('RemovalRequest', `/api/v1/admin/verification/schools/${encodeURIComponent(schoolId.value)}/requests`, { after, signal })
        : Promise.resolve({ items: [], next: '' }),
    { onDenied: deniedList },
  );
  const jobs = useScopedInfiniteQuery<Job>(
    (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'verification', schoolId.value, 'jobs'], (after, signal) =>
      schoolId.value
        ? api.list('Job', `/api/v1/admin/verification/jobs?school_id=${encodeURIComponent(schoolId.value)}`, { after, signal })
        : Promise.resolve({ items: [], next: '' }),
    { onDenied: deniedList },
  );
  const suggestions = useScopedInfiniteQuery<Suggestion>(
    (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'verification', schoolId.value, 'suggestions'], (after, signal) => api.list('Suggestion', '/api/v1/admin/verification/suggestions', { after, signal }),
    { onDenied: deniedList },
  );
  const schoolConfig = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'verification', schoolId.value, 'schoolConfig'], async (signal) => {
    const school = schoolId.value;
    try {
      return await api.get('School', `/api/v1/admin/verification/schools/${encodeURIComponent(school)}`, signal);
    } catch (error_) {
      if (errorCode(error_) === 'not_found') return blankSchool(school);
      throw error_;
    }
  }, { onDenied: deniedList });
  const currentPaged = computed(() => {
    if (tab.value === 'reviews') return applications;
    if (tab.value === 'requests') return removals;
    if (tab.value === 'jobs') return jobs;
    if (tab.value === 'suggestions') return suggestions;
    return undefined;
  });
  const { credentialOptions, credentialUser } = useCredentialOptions(api, 'Credential', schoolId, schools, deniedList);
  return {
    applications, removals, jobs, suggestions, schoolConfig, currentPaged,
    credentialOptions, credentialUser,
  };
}

export function useCredentialOptions<K extends 'Credential' | 'TeacherCredential'>(
  api: VerificationApi,
  kind: K,
  schoolId: Ref<string>,
  schools: Ref<School[]>,
  onDenied: (cause: ApiError) => void,
) {
  const scope = useQueryScope();
  const credentialUser = shallowRef<UserMatch>();
  const selectedSchool = computed(() => {
    const userSchool = credentialUser.value?.school;
    return scope.value.schoolId ||
      schools.value.find(item => item.id === userSchool || item.name === userSchool)?.id ||
      schoolId.value;
  });
  const credentialOptions = useScopedInfiniteQuery<Schemas[K]>(
    s => [s.principalId ?? 'anon', selectedSchool.value || 'global', 'verification', kind, credentialUser.value?.account],
    (after, signal) => {
      const user = credentialUser.value;
      const school = selectedSchool.value;
      if (!user || !school) return Promise.resolve({ items: [], next: '' });
      const query = new URLSearchParams({ owner: user.account, school_id: school });
      const path = kind === 'Credential' ? 'credentials' : 'teacher-credentials';
      return api.list(kind, `/api/v1/admin/verification/${path}?${query}`, { after, signal });
    },
    { onDenied },
  );
  return { credentialUser, credentialOptions };
}
