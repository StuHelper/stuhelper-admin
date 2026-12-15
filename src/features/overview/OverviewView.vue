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
  CircleUserRound,
  Clock,
  Coins,
  FileCheck,
  FilePenLine,
  GraduationCap,
  HardDrive,
  IdCard,
  KeyRound,
  Link2,
  Mail,
  MessageSquare,
  MessageSquareWarning,
  MessagesSquare,
  RefreshCw,
  ShieldAlert,
  UserRoundX,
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
  const school = encodeURIComponent(effectiveSchoolId.value);
  const items: TodoCard[] = [];
  function scoped(path: string) {
    if (!school) return path;
    return `${path}${path.includes('?') ? '&' : '?'}school=${school}`;
  }
  function add(key: string, count: number | undefined, icon: Component, to: string, highlight = false) {
    if (count !== undefined) items.push({ key, count, icon, to, danger: highlight && count > 0 });
  }

  add('moderation', data.pending_reviews, MessageSquare, scoped('/moderation/queue?state=waiting'));
  add('community', data.pending_community, MessagesSquare, scoped('/moderation/queue?state=waiting&type=community'));
  add('resources', data.pending_resources, FileCheck, scoped('/resources/reviews'));
  add('avatars', data.pending_avatars, CircleUserRound, scoped('/moderation/queue?tab=avatars'));
  add('nicknames', data.pending_nicknames, IdCard, scoped('/moderation/queue?tab=nicknames'));
  add('teacherHomepageMatches', data.pending_teacher_homepage_matches, Link2,
    scoped('/catalog/teacher-sites/matching'));
  add('teacherHomepageRequests', data.pending_teacher_homepage_requests, FilePenLine,
    scoped('/catalog/teacher-sites/requests'));
  add('teacherHomepageComplaints', data.pending_teacher_homepage_complaints, MessageSquareWarning,
    scoped('/moderation/queue?state=waiting&type=teacher_homepage'));
  add('accountDeletions', data.pending_account_deletions, UserRoundX, '/system/closures?actionable=1');

  if (data.pending_student_verifications === undefined && data.pending_teacher_verifications === undefined) {
    add('verification', data.pending_verifications, BadgeCheck, scoped('/verification'));
  } else {
    add('studentVerification', data.pending_student_verifications, GraduationCap, scoped('/verification'));
    add('teacherVerification', data.pending_teacher_verifications, BadgeCheck, scoped('/verification/teachers'));
  }
  add('feedback', data.pending_feedback, Mail, '/moderation/feedback');
  add('refunds', data.pending_refunds, Coins, '/billing/refunds');
  add('openPlatform', data.pending_open_apps, KeyRound, '/open-platform');
  add('guardCases', data.open_guard_cases, ShieldAlert, '/moderation/reading-cases', true);
  add('storage', data.blocked_storage_jobs, HardDrive, '/storage', true);
  add('outboxDeadLetters', data.outbox_dead_letters, RefreshCw, '/system/event-retries', true);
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
