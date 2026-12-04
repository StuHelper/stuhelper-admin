<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import type { SchoolCapability } from '#/shared/ui/admin-candidates';

import { computed, provide, ref, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Select } from 'ant-design-vue';

import { useAsync } from '#/shared/composables/async';
import { scopeLeaveChecks } from '#/shared/composables/leave';
import { useHttp, useSession } from '#/shared/session';
import { createCandidateControl, loadSchoolCandidates } from '#/shared/ui/admin-candidates';
import LoadState from '#/shared/ui/LoadState.vue';

import ScopedCampusContext from './ScopedCampusContext.vue';

const props = defineProps<{ capability: SchoolCapability }>();
const { t } = useI18n();
const http = useHttp();
const session = useSession();
const school = ref('');
const control = createCandidateControl();
const checks = new Set<() => boolean>();
provide(scopeLeaveChecks, checks);

const candidates = useAsync((signal) => loadSchoolCandidates(http, props.capability, signal));
const schools = computed(() => candidates.data.value?.items ?? []);
const displayOptions = computed(() => control.options(schools.value));
const selected = computed(() => displayOptions.value[schools.value.findIndex(({ value }) => value === school.value)]?.value);
const ready = computed(() => school.value !== '' && candidates.status.value === 'ready');

watch(candidates.data, (result) => {
  school.value = result?.defaultSchool ?? '';
}, { flush: 'sync' });

watch(
  [() => props.capability, () => session.session.value?.profile.id],
  () => {
    control.clear();
    void candidates.reload();
  },
  { immediate: true },
);

function select(value: SelectValue) {
  const target = typeof value === 'string' ? control.identify(value, schools.value) : undefined;
  if (!target || target === school.value || ![...checks].every((allows) => allows())) return;
  school.value = target;
}
</script>

<template>
  <div>
    <div
      v-if="schools.length > 1"
      class="flex flex-wrap items-center gap-2 px-4 pt-3"
    >
      <label class="font-medium" for="admin-work-school">{{ t('page.common.school') }}</label>
      <Select
        id="admin-work-school"
        :value="selected"
        :options="displayOptions"
        :aria-label="t('page.common.school')"
        class="w-64 max-w-full"
        option-filter-prop="label"
        show-search
        @change="select"
      />
    </div>
    <ScopedCampusContext v-if="ready" :key="school" :school="school">
      <slot></slot>
    </ScopedCampusContext>
    <div v-else class="p-4">
      <LoadState
        :status="candidates.status.value"
        :error="candidates.error.value"
        @retry="candidates.reload"
      />
    </div>
  </div>
</template>
