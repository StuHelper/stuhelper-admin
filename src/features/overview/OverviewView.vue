<script setup lang="ts">
import type { Component } from 'vue';
import type { AdminOverview } from './api';

import { queryKeys } from '@stuhelper/sdk/query-keys';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink } from 'vue-router';

import { Alert, Button, Card, Table, Tag } from 'ant-design-vue';
import {
  Activity,
  BadgeCheck,
  Clock,
  Coins,
  FileCheck,
  HardDrive,
  KeyRound,
  Mail,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  ShieldAlert,
} from 'lucide-vue-next';

import { useFormat } from '#/shared/format';
import { useSchoolScope } from '#/shared/school-scope';
import { useHttp, useSession } from '#/shared/session';
import { useShellState } from '#/shared/shell-state';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useScopedQuery } from '#/shared/composables/async';

import { getAdminOverview } from './api';

const { t, te } = useI18n();
const format = useFormat();
const http = useHttp();
const session = useSession();
const { schoolId: urlSchoolId } = useSchoolScope();
const shellState = useShellState();

const effectiveSchoolId = computed(() => urlSchoolId.value);
const principalId = computed(() => session.session.value?.profile.id ?? 'guest');
const showModules = ref(false);

const overviewQuery = useScopedQuery<AdminOverview>(
  () =>
    queryKeys.admin.overview({
      principalId: principalId.value,
      schoolId: effectiveSchoolId.value || undefined,
    }),
  (signal) => getAdminOverview(http, effectiveSchoolId.value || undefined, signal),
  {
    immediate: true,
    keepData: true,
    staleTime: 15_000,
    enabled: computed(() => session.state.value === 'member'),
  },
);

watch(
  () => overviewQuery.data.value,
  (data) => {
    if (!data) return;
    shellState.health.value = {
      guardTideMode: data.guard_tide_mode,
      degradedModules: data.degraded_modules ?? [],
      updatedAt: data.generated_at,
    };
  },
  { immediate: true },
);

interface TodoCard {
  key: string;
  count: number;
  icon: Component;
  to: string;
  danger?: boolean;
}

const todoCards = computed<TodoCard[]>(() => {
  const data = overviewQuery.data.value;
  if (!data) return [];
  const schoolQuery = effectiveSchoolId.value ? `&school=${encodeURIComponent(effectiveSchoolId.value)}` : '';
  const items: TodoCard[] = [];
  if (typeof data.pending_reviews === 'number') {
    items.push({
      key: 'moderation',
      count: data.pending_reviews,
      icon: MessageSquare,
      to: `/moderation/queue?state=waiting${schoolQuery}`,
    });
  }
  if (typeof data.pending_community === 'number') {
    items.push({
      key: 'community',
      count: data.pending_community,
      icon: MessagesSquare,
      to: `/moderation/queue?state=waiting&type=community_post${schoolQuery}`,
    });
  }
  if (typeof data.pending_resources === 'number') {
    items.push({
      key: 'resources',
      count: data.pending_resources,
      icon: FileCheck,
      to: effectiveSchoolId.value
        ? `/resources/reviews?school=${encodeURIComponent(effectiveSchoolId.value)}`
        : '/resources/reviews',
    });
  }
  if (typeof data.pending_verifications === 'number') {
    items.push({
      key: 'verification',
      count: data.pending_verifications,
      icon: BadgeCheck,
      to: effectiveSchoolId.value
        ? `/verification?school=${encodeURIComponent(effectiveSchoolId.value)}`
        : '/verification',
    });
  }
  if (typeof data.pending_feedback === 'number') {
    items.push({
      key: 'feedback',
      count: data.pending_feedback,
      icon: Mail,
      to: '/moderation/feedback',
    });
  }
  if (typeof data.pending_refunds === 'number') {
    items.push({
      key: 'refunds',
      count: data.pending_refunds,
      icon: Coins,
      to: '/billing/refunds',
    });
  }
  if (typeof data.pending_open_apps === 'number') {
    items.push({
      key: 'openPlatform',
      count: data.pending_open_apps,
      icon: KeyRound,
      to: '/open-platform',
    });
  }
  if (typeof data.open_guard_cases === 'number') {
    items.push({
      key: 'guardCases',
      count: data.open_guard_cases,
      icon: ShieldAlert,
      to: '/moderation/reading-cases',
      danger: data.open_guard_cases > 0,
    });
  }
  if (typeof data.blocked_storage_jobs === 'number') {
    items.push({
      key: 'storage',
      count: data.blocked_storage_jobs,
      icon: HardDrive,
      to: '/storage',
      danger: data.blocked_storage_jobs > 0,
    });
  }
  if (typeof data.outbox_dead_letters === 'number') {
    items.push({
      key: 'outboxDeadLetters',
      count: data.outbox_dead_letters,
      icon: RefreshCw,
      to: '/system/event-retries',
      danger: data.outbox_dead_letters > 0,
    });
  }
  return items;
});

const degradedModules = computed(() => overviewQuery.data.value?.degraded_modules ?? []);
const modules = computed(() => overviewQuery.data.value?.modules ?? []);
const tideMode = computed(() => overviewQuery.data.value?.guard_tide_mode ?? '');
const tideLabel = computed(() => {
  if (!tideMode.value) return '';
  const key = `page.accessGuard.tide.${tideMode.value}`;
  return te(key) ? t(key) : tideMode.value;
});

const columns = computed(() => [
  { dataIndex: 'id', key: 'id', title: t('page.overview.module') },
  { key: 'state', title: t('page.overview.lifecycle') },
  { key: 'health', title: t('page.overview.health') },
]);

const stateColor: Record<string, string> = {
  ready: 'green',
  starting: 'blue',
  stopping: 'orange',
  stopped: 'default',
  disabled: 'default',
  failed: 'red',
};

const loadStatus = computed(() => {
  if (session.state.value === 'loading') return 'loading';
  if (session.state.value !== 'member') return 'error';
  if (overviewQuery.status.value === 'loading' && !overviewQuery.data.value) return 'loading';
  if (overviewQuery.status.value === 'error') return 'error';
  return 'ready';
});

const loadError = computed(() => {
  if (session.state.value === 'guest') return 'unauthenticated';
  if (session.state.value === 'error') return 'unavailable';
  return overviewQuery.error.value;
});
function retryLoad() {
  if (session.state.value !== 'member') {
    void session.reload();
  } else {
    void overviewQuery.reload();
  }
}
</script>

<template>
  <AdminPage :title="t('page.framework.title')">
    <template #extra>
      <Tag v-if="tideMode" data-testid="overview-tide" color="blue" class="!m-0 !inline-flex items-center gap-1 whitespace-nowrap">
        <Activity class="size-3.5" aria-hidden="true" />
        <span>{{ t('shell.health.tide', { mode: tideLabel }) }}</span>
      </Tag>
      <Button
        size="small"
        :loading="overviewQuery.isFetching.value"
        @click="overviewQuery.reload()"
      >
        {{ t('page.overview.todoRetry') }}
      </Button>
    </template>

    <LoadState
      v-if="loadStatus !== 'ready'"
      :status="loadStatus"
      :error="loadError"
      @retry="retryLoad"
    />

    <div v-else-if="overviewQuery.data.value" class="flex flex-col gap-3">
      <Alert
        v-if="degradedModules.length > 0"
        type="warning"
        show-icon
        :message="t('page.overview.degradedNotice', { modules: degradedModules.join(', ') })"
        data-testid="overview-degraded-alert"
      >
        <template #action>
          <Button size="small" @click="overviewQuery.reload()">
            {{ t('page.overview.todoRetry') }}
          </Button>
        </template>
      </Alert>

      <Alert
        v-if="overviewQuery.data.value.oldest_pending_at"
        type="info"
        show-icon
        :message="t('page.overview.oldestPending', { time: format.dateTime(overviewQuery.data.value.oldest_pending_at) })"
      >
        <template #icon>
          <Clock class="size-4" aria-hidden="true" />
        </template>
      </Alert>

      <section
        :aria-label="t('page.overview.todoTitle')"
        class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
        data-testid="overview-todo-grid"
      >
        <RouterLink
          v-for="item in todoCards"
          :key="item.key"
          :to="item.to"
          class="block no-underline"
        >
          <Card hoverable :bordered="false" class="h-full">
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm text-muted-foreground">
                {{ t(`page.overview.todo.${item.key}`) }}
              </span>
              <component
                :is="item.icon"
                class="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </div>
            <p
              class="mb-0 mt-1 text-2xl font-semibold"
              :class="{ 'text-destructive': item.danger }"
            >
              {{ format.number(item.count) }}
            </p>
          </Card>
        </RouterLink>
      </section>

      <Card :bordered="false" :title="t('page.framework.status')">
        <template #extra>
          <Button
            v-if="modules.length > 0"
            size="small"
            :aria-expanded="showModules"
            @click="showModules = !showModules"
          >
            {{ t(showModules ? 'page.overview.hideModules' : 'page.overview.showModules') }}
          </Button>
        </template>
        <div role="status" aria-live="polite">
          <Alert
            :message="degradedModules.length > 0 ? t('page.overview.partialReady') : t('page.framework.ready')"
            :type="degradedModules.length > 0 ? 'warning' : 'success'"
            show-icon
          />
        </div>
        <Table
          v-if="modules.length > 0 && showModules"
          class="mt-3"
          :columns="columns"
          :data-source="modules"
          :pagination="false"
          row-key="id"
          size="small"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'state'">
              <Tag :color="stateColor[record.state]">
                {{ te(`page.overview.states.${record.state}`) ? t(`page.overview.states.${record.state}`) : record.state }}
              </Tag>
            </template>
            <template v-else-if="column.key === 'health'">
              {{ record.health && te(`page.overview.healthStates.${record.health}`) ? t(`page.overview.healthStates.${record.health}`) : (record.health ?? '') }}
            </template>
          </template>
        </Table>
      </Card>
    </div>
  </AdminPage>
</template>
