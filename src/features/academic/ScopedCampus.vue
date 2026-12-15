<script lang="ts">
import type { SessionStore } from '#/shared/session';

const rememberedSchools = new WeakMap<SessionStore, { actor: string; byArea: Map<string, string> }>();
</script>

<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import type { SchoolCapability } from '#/shared/ui/admin-candidates';

import { useQueryClient } from '@tanstack/vue-query';
import { computed, getCurrentInstance, inject, provide, ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Select } from 'ant-design-vue';

import { useScopedQuery } from '#/shared/composables/async';
import { type LeaveCheck, scopeLeaveChecks } from '#/shared/composables/leave';
import { batchersKey, clearScopeQueries } from '#/shared/query';
import { useSchoolScope } from '#/shared/school-scope';
import { useHttp, useSession } from '#/shared/session';
import { shellStateKey } from '#/shared/shell-state';
import { createCandidateControl, loadSchoolCandidates } from '#/shared/ui/admin-candidates';
import LoadState from '#/shared/ui/LoadState.vue';

import ScopedCampusContext from './ScopedCampusContext.vue';

const props = defineProps<{ capability: SchoolCapability }>();
const { t } = useI18n();
const http = useHttp();
const session = useSession();
const viewer = computed(() => session.session.value?.profile.id);
const route = useRoute();
const mountedPath = route.path;
const area = mountedPath.split('/')[1] ?? '';
const { schoolId: urlSchoolId } = useSchoolScope();
const shellState = inject(shellStateKey, undefined);
const batchers = getCurrentInstance() ? inject(batchersKey, undefined) : undefined;
let queryClient: ReturnType<typeof useQueryClient> | undefined;
try {
  queryClient = useQueryClient();
} catch {
  // Isolated unit tests without VueQueryPlugin.
}
const school = ref('');
const control = createCandidateControl();
const checks = new Set<LeaveCheck>();
provide(scopeLeaveChecks, checks);

async function canChangeSchool() {
  for (const allows of checks) {
    if (!(await allows())) return false;
  }
  return true;
}

watch(
  school,
  (nextSchool, prevSchool) => {
    if (prevSchool && prevSchool !== nextSchool) {
      if (queryClient) {
        clearScopeQueries(queryClient, {
          principalId: viewer.value ?? null,
          schoolId: prevSchool,
        });
      }
      batchers?.reset();
    }
  },
  { flush: 'sync' },
);

const candidates = useScopedQuery(
  (s) => [s.principalId ?? 'anon', 'actor', 'academic', 'ScopedCampus', 'candidates', props.capability],
  (signal) => loadSchoolCandidates(http, props.capability, signal),
);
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
  if (shellState && result?.items.length) {
    const merged = { ...shellState.knownSchools.value };
    for (const item of result.items) merged[item.value] = item.label;
    shellState.knownSchools.value = merged;
  }
  const fromUrl = urlSchoolId.value;
  if (fromUrl && result?.items.some(({ value }) => value === fromUrl)) {
    school.value = fromUrl;
    return;
  }
  const remembered = rememberedSchools.get(session);
  const preferred = remembered?.actor === viewer.value ? remembered?.byArea.get(area) : undefined;
  const resolved = preferred && result?.items.some(({ value }) => value === preferred)
    ? preferred
    : (result?.defaultSchool ?? '');
  school.value = resolved;
  // Keep URL ?school= consistent with the actual authorized school operating in this workbench.
  if (fromUrl && resolved && fromUrl !== resolved) {
    urlSchoolId.value = resolved;
  }
}, { flush: 'sync' });

watch(urlSchoolId, async (nextUrlSchool) => {
  if (route.path !== mountedPath || candidates.status.value !== 'ready' || !school.value) return;
  if (!nextUrlSchool) {
    // School-scoped workbenches require an active school; keep the global header switcher aligned.
    urlSchoolId.value = school.value;
    return;
  }
  if (nextUrlSchool === school.value) return;
  if (!schools.value.some(({ value }) => value === nextUrlSchool)) {
    urlSchoolId.value = school.value;
    return;
  }
  const allowed = await canChangeSchool();
  if (route.path !== mountedPath || urlSchoolId.value !== nextUrlSchool) return;
  if (!allowed) {
    urlSchoolId.value = school.value;
    return;
  }
  school.value = nextUrlSchool;
});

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

async function select(value: SelectValue) {
  const target = typeof value === 'string' ? control.identify(value, schools.value) : undefined;
  if (!target || target === school.value || !(await canChangeSchool())) return;
  school.value = target;
  if (urlSchoolId.value !== target) urlSchoolId.value = target;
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
