<script setup lang="ts">
import type { AdminOverview } from '#/features/overview/api';

import { queryKeys } from '@stuhelper/sdk/query-keys';
import { computed, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

import { Tag } from 'ant-design-vue';
import { Activity, ShieldAlert } from 'lucide-vue-next';

import { getAdminOverview } from '#/features/overview/api';
import { useScopedQuery } from '#/shared/composables/async';
import { useSchoolScope } from '#/shared/school-scope';
import { useHttp, useSession } from '#/shared/session';
import { useShellState } from '#/shared/shell-state';

const { t, te } = useI18n();
const http = useHttp();
const session = useSession();
const { schoolId } = useSchoolScope();
const { health } = useShellState();

const principalId = computed(() => session.session.value?.profile.id ?? 'guest');

const overviewQuery = useScopedQuery<AdminOverview>(
  () =>
    queryKeys.admin.overview({
      principalId: principalId.value,
      schoolId: schoolId.value || undefined,
    }),
  (signal) => getAdminOverview(http, schoolId.value || undefined, signal),
  {
    immediate: true,
    keepData: true,
    staleTime: 60_000,
    enabled: computed(() => session.state.value === 'member'),
  },
);

watch(
  [() => overviewQuery.data.value, schoolId, () => session.state.value],
  ([data, , state]) => {
    if (state !== 'member' || !data) {
      health.value = { degradedModules: [] };
      return;
    }
    health.value = {
      guardTideMode: data.guard_tide_mode,
      degradedModules: data.degraded_modules ?? [],
      updatedAt: data.generated_at,
    };
  },
  { immediate: true },
);

const tideMode = computed(() => health.value.guardTideMode || '');
const degradedCount = computed(() => health.value.degradedModules.length);

const tideLabel = computed(() => {
  if (!tideMode.value) return '';
  const key = `page.accessGuard.tide.${tideMode.value}`;
  return te(key) ? t(key) : tideMode.value;
});

const tideColor = computed(() => {
  if (tideMode.value === 'exams') return 'volcano';
  if (tideMode.value === 'enrollment') return 'gold';
  return 'blue';
});

const schoolQuery = computed(() => (schoolId.value ? { school: schoolId.value } : undefined));
</script>

<template>
  <div class="flex min-w-0 flex-wrap items-center gap-1" data-testid="shell-health-badge">
    <RouterLink
      v-if="tideMode"
      :to="{ path: '/system/access-guard', query: schoolQuery }"
      class="inline-flex items-center"
    >
      <Tag :color="tideColor" class="!m-0 !inline-flex items-center gap-1">
        <Activity class="size-3.5" aria-hidden="true" />
        <span>{{ t('shell.health.tide', { mode: tideLabel }) }}</span>
      </Tag>
    </RouterLink>
    <RouterLink
      v-if="degradedCount > 0"
      :to="{ path: '/', query: schoolQuery }"
      class="inline-flex items-center"
    >
      <Tag color="warning" class="!m-0 !inline-flex items-center gap-1">
        <ShieldAlert class="size-3.5" aria-hidden="true" />
        <span>{{ t('shell.health.degraded', { count: degradedCount }) }}</span>
      </Tag>
    </RouterLink>
  </div>
</template>
