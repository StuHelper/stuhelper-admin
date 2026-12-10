<script setup lang="ts">
import { computed, onScopeDispose, provide, ref } from 'vue';

import { useHostFetch } from '#/shared/api/transport';
import { isSchoolScopedContextKey, queryScopeKey } from '#/shared/scope-key';
import { useSession } from '#/shared/session';

import { createTeacherHomepageAccess, teacherHomepageAccessKey } from '../teacher-homepage/access';
import { campusKey, type CampusStatus } from './campus';

const props = defineProps<{ school: string }>();
// The parent keys this provider by school; the previous page never sees a new
// school value while its requests and mutations are settling.
const school = ref(props.school);
const active = ref(true);
onScopeDispose(() => {
  active.value = false;
});
const session = useSession();
provide(isSchoolScopedContextKey, true);
provide(
  queryScopeKey,
  computed(() => ({
    principalId: session.session.value?.profile.id ?? null,
    schoolId: active.value ? props.school || null : null,
  })),
);
provide(teacherHomepageAccessKey, createTeacherHomepageAccess(session, useHostFetch(), school));
provide(campusKey, {
  failure: ref(''),
  id: school,
  load: async () => {},
  status: ref<CampusStatus>('ready'),
});
</script>

<template>
  <slot></slot>
</template>
