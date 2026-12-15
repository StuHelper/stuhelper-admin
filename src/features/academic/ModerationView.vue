<script setup lang="ts">
import type {
  AdminEntry,
  Task,
} from './api';

import { computed, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { useEventListener, useMediaQuery } from '@vueuse/core';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Drawer,
  Space,
  Table,
  Tag,
} from 'ant-design-vue';

import { useMutation } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import ModerationFilters from './ModerationFilters.vue';
import { useModerationRows } from './moderationRows';
import { useAcademicAdmin } from './api';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import ModerationBatch from './ModerationBatch.vue';
import { isReviewShortcut } from '#/shared/ui/reviewShortcuts';
import { stateColor } from '#/shared/ui/state-color';

import { useReceiptTracker } from './receiptTracker';
import { useCampusId } from './campus';
import CampusPending from './CampusPending.vue';
import CategoryCounts from './CategoryCounts.vue';
import CommunityModerationPanel from './CommunityModerationPanel.vue';
import DecisionPanel from './DecisionPanel.vue';
import TeacherHomepageComplaintPanel from './TeacherHomepageComplaintPanel.vue';

const communityContentKinds = new Set(['community_post', 'community_comment', 'boya_material']);
function isCommunityKind(kind?: string): boolean {
  return !!kind && communityContentKinds.has(kind);
}

/**
 * Moderation workbench. "queue" lists moderation tasks (reviews, reports,
 * edit and delete requests, appeals); "content" lists review entries by state.
 */
const props = withDefaults(
  defineProps<{ active?: boolean; embedded?: boolean; mode: 'content' | 'queue' }>(),
  { active: true, embedded: false },
);
const { t, te } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const errorText = useErrorText();
const school = useCampusId();
const api = useAcademicAdmin();
const splitPane = useMediaQuery('(min-width: 1024px)');
const categoryCounts = useTemplateRef('categoryCounts');
const decisionPanel = useTemplateRef('decisionPanel');
const selectedQuery = useOptionalRouteQuery('selected', '', 'replace');
interface Selection {
  community?: boolean;
  entryId?: string;
  taskId?: string;
  teacherHomepage?: boolean;
}
const selected = shallowRef<Selection>();
const panelUncertain = ref(false);
const panelBusy = ref(false);
const panelDirty = ref(false);

const { rows, tasks, entries, filters, invalidRange } = useModerationRows(props, school, () => {
  selected.value = undefined;
  chosen.value = [];
});
const locked = computed(
  () =>
    panelBusy.value ||
    panelDirty.value ||
    batch.busy.value ||
    batch.uncertain.value,
);

function canLeave() {
  return (
    !(panelBusy.value || panelDirty.value) ||
    confirm(t(panelUncertain.value ? 'page.common.leaveUncertain' : 'page.common.leaveUnsaved'))
  );
}
useLeaveGuard(() => {
  if (panelUncertain.value || batch.uncertain.value) return t('page.common.leaveUncertain');
  return locked.value ? t('page.common.leaveUnsaved') : '';
});
const lastResult = ref('');
const autoNext = ref(true);
function targetOf(row: AdminEntry | Task): Selection {
  return 'submission' in row
    ? {
        taskId: row.id,
        teacherHomepage: row.content_kind === 'teacher_homepage',
        community: isCommunityKind(row.content_kind),
      }
    : { entryId: row.id };
}
function neighbour(step: number) {
  const rows = visibleRows();
  const current = selected.value?.taskId ?? selected.value?.entryId;
  const index = rows.findIndex((row) => row.id === current);
  const row = index === -1 ? undefined : rows[index + step];
  return row ? targetOf(row) : undefined;
}
function visibleRows() {
  return props.mode === 'queue' ? tasks.value : entries.value;
}
function move(step: number) {
  const target = neighbour(step);
  if (target) open(target);
}
function refreshQueue() {
  void categoryCounts.value?.reload();
  return rows.reload();
}
const trackPendingReceipt = useReceiptTracker(lastResult, refreshQueue);

// A decision may remove its row from the filter, so find the next row before reloading.
async function decided(message: string, result?: Task) {
  const current = selected.value?.taskId ?? selected.value?.entryId;
  const following = neighbour(1);
  lastResult.value = message;
  await refreshQueue();
  if (!autoNext.value) return;
  const fallback = visibleRows().find(
    (row) => row.id !== current && ('submission' in row ? row.state === 'waiting' : true),
  );
  const nextTarget = following ?? (fallback ? targetOf(fallback) : undefined);
  if (nextTarget) {
    if (result?.state === 'decided') trackPendingReceipt(result);
    panelDirty.value = false;
    selected.value = nextTarget;
    if (props.mode === 'queue') {
      selectedQuery.value = nextTarget.taskId ?? nextTarget.entryId ?? '';
    }
  } else if (props.mode === 'queue') {
    selectedQuery.value = '';
  }
}
async function open(target: Selection) {
  if (selected.value && !(await canLeave())) return;
  selected.value = target;
  if (props.mode === 'queue') {
    selectedQuery.value = target.taskId ?? target.entryId ?? '';
  }
}
async function close() {
  if (await canLeave()) {
    selected.value = undefined;
    if (props.mode === 'queue') selectedQuery.value = '';
  }
}
watch(
  () => [rows.items.value, rows.status.value, selectedQuery.value, school.value] as const,
  ([items, status, queryId, schoolId], _, onCleanup) => {
    if (props.mode !== 'queue') return;
    if (!queryId) {
      if (selected.value && !panelBusy.value && !panelDirty.value) {
        selected.value = undefined;
      }
      return;
    }
    const currentId = selected.value?.taskId ?? selected.value?.entryId;
    if (currentId === queryId) return;
    const match = items.find((row) => row.id === queryId);
    if (match) {
      selected.value = targetOf(match);
    } else if (schoolId && status === 'ready') {
      const controller = new AbortController();
      onCleanup(() => controller.abort());
      void api.task(queryId, controller.signal).then(
        (record) => {
          if (controller.signal.aborted || selectedQuery.value !== queryId) return;
          selected.value = targetOf(record);
        },
        () => {
          if (controller.signal.aborted || selectedQuery.value !== queryId) return;
          selected.value = { taskId: queryId };
        },
      );
    }
  },
  { immediate: true },
);

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!props.active || props.mode !== 'queue' || !isReviewShortcut(event)) return;
  const key = event.key.toLowerCase();
  if (key === 'j') {
    event.preventDefault();
    if (!selected.value) {
      const first = visibleRows()[0];
      if (first) open(targetOf(first));
    } else {
      move(1);
    }
  } else if (key === 'k') {
    event.preventDefault();
    if (!selected.value) {
      const first = visibleRows()[0];
      if (first) open(targetOf(first));
    } else {
      move(-1);
    }
  } else if (key === 'a' && selected.value && !selected.value.teacherHomepage) {
    event.preventDefault();
    decisionPanel.value?.quickApprove();
  } else if (key === 'r' && selected.value && !selected.value.teacherHomepage) {
    event.preventDefault();
    decisionPanel.value?.focusReject();
  } else if (event.key === ' ' && selected.value && !selected.value.teacherHomepage) {
    event.preventDefault();
    decisionPanel.value?.togglePreviewZoom();
  }
});
function pending(busy: boolean, dirty: boolean, uncertain = false) {
  panelBusy.value = busy;
  panelDirty.value = dirty;
  panelUncertain.value = uncertain;
}

const batch = useMutation({ schoolScoped: true });
const chosen = ref<string[]>([]);
watch(
  school,
  () => {
    selected.value = undefined;
    chosen.value = [];
    rows.clear();
    if (school.value) void rows.reload();
  },
  { immediate: true, flush: 'sync' },
);

function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
const taskColumns = computed(() => [
  { key: 'kind', title: t('page.moderation.taskType') },
  { key: 'category', title: t('page.moderation.category') },
  { key: 'reason', title: t('page.moderation.submissionNote'), ellipsis: true },
  { key: 'state', title: t('page.common.status') },
  { key: 'updated', title: t('page.common.updatedAt') },
  { key: 'action', title: t('page.common.operation') },
]);
const entryColumns = computed(() => [
  { key: 'title', title: t('page.moderation.content'), ellipsis: true },
  { key: 'kind', title: t('page.moderation.contentKind') },
  { key: 'state', title: t('page.common.status') },
  { key: 'published', title: t('page.moderation.publishedAt') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <component
    :is="embedded ? 'div' : AdminPage"
    class="min-w-0 max-w-full"
    v-bind="embedded ? {} : {
      title: t(mode === 'queue' ? 'page.moderation.queueTitle' : 'page.moderation.contentTitle'),
      description: t(mode === 'queue' ? 'page.moderation.queueIntro' : 'page.moderation.contentIntro'),
    }"
  >
    <div class="flex min-w-0 flex-col gap-3">
      <Alert v-if="lastResult" type="success" show-icon closable :message="lastResult" @close="lastResult = ''" />
      <ModerationFilters
        :filters="filters"
        :mode="mode"
        :school="school"
        :locked="locked"
        :invalid-range="invalidRange"
        @submit="rows.reload"
      />

      <CampusPending v-if="!school" @ready="school = $event" />
      <CategoryCounts
        v-if="school && mode === 'queue'"
        ref="categoryCounts"
        :school="school"
        :active="filters.category"
        :active-kind="filters.kind"
        @pick="(value) => { if (!locked) { filters.category = value; void rows.reload(); } }"
        @pick-kind="(value) => { if (!locked) { filters.kind = value; void rows.reload(); } }"
      />
      <div
        v-if="school"
        class="grid min-w-0 items-start gap-3"
        :class="mode === 'queue' && splitPane && selected ? 'lg:grid-cols-[minmax(360px,460px)_minmax(0,1fr)]' : ''"
      >
        <div class="flex min-w-0 flex-col gap-3">
          <Card :bordered="false">
        <div v-if="rows.items.value.length === 0">
          <LoadState
            :status="rows.status.value"
            :error="rows.error.value"
            :empty="true"
            :empty-text="t('page.moderation.empty')"
            @retry="rows.reload"
          />
          <div
            v-if="rows.status.value === 'ready' && rows.next.value"
            class="mt-4 flex justify-center"
          >
            <Button
              :loading="rows.appending.value"
              :disabled="locked"
              @click="rows.loadMore"
            >
              {{ t('page.common.loadMore') }}
            </Button>
          </div>
        </div>
        <template v-else>
          <Table
            v-if="mode === 'queue'"
            :columns="taskColumns"
            :data-source="tasks"
            :pagination="false"
            row-key="id"
            size="middle"
            :scroll="{ x: 720 }"
            :row-selection="{
              selectedRowKeys: chosen,
              onChange: (keys: (string | number)[]) =>
                (chosen = keys.map(String).slice(0, 20)),
              getCheckboxProps: (row: Task) => ({
                disabled:
                  row.state !== 'waiting' ||
                  row.content_kind === 'teacher_homepage' ||
                  isCommunityKind(row.content_kind) ||
                  locked,
              }),
            }"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'kind'">
                <div>{{ label(`page.moderation.taskKind.${record.submission.kind}`) }}</div>
                <span v-if="record.content_kind === 'teacher_homepage'" class="text-muted-foreground text-xs">
                  {{ t('page.teacherHomepage.moderation.kind') }}
                </span>
                <span v-else-if="isCommunityKind(record.content_kind)" class="text-muted-foreground text-xs">
                  {{ label(`page.moderation.kind.${record.content_kind}`) }}
                </span>
              </template>
              <template v-else-if="column.key === 'category'">
{{
                (record.decision?.category ?? record.submission.category)
                  ? label(`page.moderation.categories.${record.decision?.category ?? record.submission.category}`)
                  : t('page.moderation.uncategorized')
              }}
</template>
              <template v-else-if="column.key === 'reason'">
{{
                record.submission.reason === 'content_review'
                  ? t('page.moderation.ruleReview')
                  : record.submission.reason
              }}
</template>
              <template v-else-if="column.key === 'state'">
<Tag :color="stateColor(record.state)">
{{
                  label(`page.moderation.taskState.${record.state}`)
                }}
</Tag>
</template>
              <template v-else-if="column.key === 'updated'">
{{
                format.dateTime(record.updated_at)
              }}
</template>
              <template v-else-if="column.key === 'action'">
                <Button
                  type="link"
                  size="small"
                  :disabled="panelBusy || batch.busy.value"
                  @click="open(targetOf(record as Task))"
                  >
{{ t('page.common.open') }}
</Button>
              </template>
            </template>
          </Table>
          <Table
            v-else
            :columns="entryColumns"
            :data-source="entries"
            :pagination="false"
            row-key="id"
            size="middle"
            :scroll="{ x: 720 }"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'title'">
{{
                record.input.title || record.input.body.slice(0, 60)
              }}
</template>
              <template v-else-if="column.key === 'kind'">
{{
                t(`page.moderation.kind.${record.input.kind}`)
              }}
</template>
              <template v-else-if="column.key === 'state'">
<Tag :color="stateColor(record.state)">{{ label(`page.moderation.state.${record.state}`) }}</Tag><Tag v-if="record.featured" color="green">
{{
                  t('page.moderation.featured')
                }}
</Tag>
</template>
              <template v-else-if="column.key === 'published'">
{{
                record.published_at
                  ? format.dateTime(record.published_at)
                  : t('page.common.notProvided')
              }}
</template>
              <template v-else-if="column.key === 'action'">
                <Button
                  type="link"
                  size="small"
                  :disabled="panelBusy"
                  @click="open({ entryId: String(record.id) })"
                  >
{{ t('page.common.open') }}
</Button>
              </template>
            </template>
          </Table>
          <div class="mt-4 flex justify-center">
            <Button
              v-if="rows.next.value"
              :loading="rows.appending.value"
              :disabled="locked"
              @click="rows.loadMore"
              >
{{ t('page.common.loadMore') }}
</Button>
          </div>
          <p
            v-if="rows.status.value === 'error'"
            class="text-destructive mt-2"
            role="alert"
          >
            {{ errorText(rows.error.value) }}
          </p>
        </template>
      </Card>

          <ModerationBatch
            v-if="mode === 'queue' && school"
            :key="school"
            v-model:chosen="chosen"
            :tasks="tasks"
            :batch="batch"
            @changed="refreshQueue"
          />
        </div>

        <div
          v-if="mode === 'queue' && splitPane && selected"
          class="min-w-0"
          data-testid="moderation-split-detail"
        >
          <Card :bordered="false" :title="t('page.moderation.detailTitle')">
            <template #extra>
              <Space>
                <Checkbox v-model:checked="autoNext">{{ t('page.moderation.autoNext') }}</Checkbox>
                <Button size="small" :disabled="panelBusy || !neighbour(-1)" @click="move(-1)">{{ t('page.moderation.previous') }}</Button>
                <Button size="small" :disabled="panelBusy || !neighbour(1)" @click="move(1)">{{ t('page.moderation.next') }}</Button>
                <Button size="small" @click="close">{{ t('page.common.cancel') }}</Button>
              </Space>
            </template>
            <p class="mb-3 text-xs text-muted-foreground" data-testid="moderation-shortcut-hint">
              {{ t('page.moderation.shortcutsHint') }}
            </p>
            <TeacherHomepageComplaintPanel
              v-if="selected?.teacherHomepage && selected.taskId"
              :key="selected.taskId"
              :school-id="school"
              :task-id="selected.taskId"
              @pending="pending"
              @decided="decided"
              @changed="refreshQueue"
            />
            <CommunityModerationPanel
              ref="decisionPanel"
              v-else-if="selected?.community && selected.taskId"
              :key="selected.taskId"
              :school-id="school"
              :task-id="selected.taskId"
              @pending="pending"
              @decided="decided"
              @changed="refreshQueue"
            />
            <DecisionPanel
              v-else-if="selected"
              ref="decisionPanel"
              :key="selected.taskId ?? selected.entryId"
              :school-id="school"
              :task-id="selected.taskId"
              :entry-id="selected.entryId"
              @decided="decided"
              @pending="pending"
              @changed="refreshQueue"
            />
          </Card>
        </div>
      </div>
    </div>

    <Drawer
      v-if="!(mode === 'queue' && splitPane)"
      :open="!!selected"
      :width="760"
      :title="t('page.moderation.detailTitle')"
      :mask-closable="false"
      @close="close"
    >
      <!-- Navigation sits in the body so narrow screens keep the title and close button readable. -->
      <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
        <Checkbox v-model:checked="autoNext">{{ t('page.moderation.autoNext') }}</Checkbox>
        <Space>
          <Button size="small" :disabled="panelBusy || !neighbour(-1)" @click="move(-1)">{{ t('page.moderation.previous') }}</Button>
          <Button size="small" :disabled="panelBusy || !neighbour(1)" @click="move(1)">{{ t('page.moderation.next') }}</Button>
        </Space>
      </div>
      <TeacherHomepageComplaintPanel
        v-if="selected?.teacherHomepage && selected.taskId"
        :key="selected.taskId"
        :school-id="school"
        :task-id="selected.taskId"
        @pending="pending"
        @decided="decided"
        @changed="refreshQueue"
      />
      <CommunityModerationPanel
        ref="decisionPanel"
        v-else-if="selected?.community && selected.taskId"
        :key="selected.taskId"
        :school-id="school"
        :task-id="selected.taskId"
        @pending="pending"
        @decided="decided"
        @changed="refreshQueue"
      />
      <DecisionPanel
        v-else-if="selected"
        ref="decisionPanel"
        @decided="decided"
        :key="selected.taskId ?? selected.entryId"
        :school-id="school"
        :task-id="selected.taskId"
        :entry-id="selected.entryId"
        @pending="pending"
        @changed="refreshQueue"
      />
    </Drawer>
  </component>
</template>
