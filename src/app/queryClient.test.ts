import { queryKeys } from '@stuhelper/sdk/query-keys';
import { ref } from 'vue';
import { describe, expect, it } from 'vitest';

import { bindAdminQueryScope, createAdminQueryClient } from './queryClient';

describe('admin QueryClient scope isolation (CACHE-SCOPE-01)', () => {
  it('clears all cached queries on account logout or switch and clears previous school scope on school switch', () => {
    const queryClient = createAdminQueryClient();
    const principalId = ref<string | undefined>('admin-a');
    const schoolId = ref<string | undefined>('school-1');
    const stop = bindAdminQueryScope(queryClient, principalId, schoolId);

    try {
      const keySchool1 = queryKeys.admin.overview({ principalId: 'admin-a', schoolId: 'school-1' });
      const keySchool2 = queryKeys.admin.overview({ principalId: 'admin-a', schoolId: 'school-2' });
      queryClient.setQueryData(keySchool1, { pending_reviews: 5 });
      queryClient.setQueryData(keySchool2, { pending_reviews: 9 });

      // Switching school clears only the previous school scope.
      schoolId.value = 'school-2';
      expect(queryClient.getQueryData(keySchool1)).toBeUndefined();
      expect(queryClient.getQueryData(keySchool2)).toEqual({ pending_reviews: 9 });

      // Switching principal (or logging out) wipes the entire account cache atomically.
      principalId.value = 'admin-b';
      expect(queryClient.getQueryData(keySchool2)).toBeUndefined();
      expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    } finally {
      stop();
    }
  });
});
