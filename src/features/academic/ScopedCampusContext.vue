<script setup lang="ts">
import { provide, ref } from 'vue';

import { useHostFetch } from '#/shared/api/transport';
import { useSession } from '#/shared/session';

import { createTeacherHomepageAccess, teacherHomepageAccessKey } from '../teacher-homepage/access';
import { campusKey, type CampusStatus } from './campus';

const props = defineProps<{ school: string }>();
// The parent keys this provider by school; the previous page never sees a new
// school value while its requests and mutations are settling.
const school = ref(props.school);
provide(teacherHomepageAccessKey, createTeacherHomepageAccess(useSession(), useHostFetch(), school));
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
