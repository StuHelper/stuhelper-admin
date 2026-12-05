<script lang="ts">
import type { SessionStore } from '#/shared/session';

const rememberedSchools = new WeakMap<SessionStore, { actor: string; byArea: Map<string, string> }>();
</script>

<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import type { SchoolCapability } from '#/shared/ui/admin-candidates';

import { computed, provide, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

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
const viewer = computed(() => session.session.value?.profile.id);
const area = useRoute().path.split('/')[1] ?? '';
const school = ref('');
const control = createCandidateControl();
const checks = new Set<() => boolean>();
provide(scopeLeaveChecks, checks);

const candidates = useAsync((signal) => loadSchoolCandidates(http, props.capability, signal));
const schools = computed(() => candidates.data.value?.items ?? []);
const displayOptions = computed(() => control.options(schools.value));
const selected = computed(() => displayOptions.value[schools.value.findIndex(({ value }) => value === school.value)]?.value);
const ready = computed(() => !!viewer.value && school.value !== '' && candidates.status.value === 'ready');
const sessionError = computed(() => {
  if (session.authenticatedSession.value?.consent_required) return 'consent_required';
  if (session.state.value === 'guest') return 'unauthenticated';
  if (session.state.value === 'error') return 'unavailable';
  return '';
});

watch(candidates.data, (result) => {
  const remembered = rememberedSchools.get(session);
  const preferred = remembered?.actor === viewer.value ? remembered?.byArea.get(area) : undefined;
  school.value = preferred && result?.items.some(({ value }) => value === preferred)
    ? preferred
    : (result?.defaultSchool ?? '');
}, { flush: 'sync' });

watch(
  [() => props.capability, viewer],
  () => {
    if (rememberedSchools.get(session)?.actor !== viewer.value) rememberedSchools.delete(session);
    control.clear();
    if (viewer.value) void candidates.reload();
    else candidates.clear();
  },
  { immediate: true, flush: 'sync' },
);

function retry() {
  if (viewer.value) void candidates.reload();
  else void session.reload();
}

function select(value: SelectValue) {
  const target = typeof value === 'string' ? control.identify(value, schools.value) : undefined;
  if (!target || target === school.value || ![...checks].every((allows) => allows())) return;
  school.value = target;
  const actor = viewer.value;
  if (actor && area) {
    const remembered = rememberedSchools.get(session);
    const byArea = remembered?.actor === actor ? remembered.byArea : new Map<string, string>();
    byArea.set(area, target);
    rememberedSchools.set(session, { actor, byArea });
  }
}
</script>

<template>
  <div>
    <div
      v-if="ready && schools.length > 1"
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
        :status="sessionError ? 'error' : (viewer ? candidates.status.value : 'loading')"
        :error="sessionError || candidates.error.value"
        @retry="retry"
      />
    </div>
  </div>
</template>
