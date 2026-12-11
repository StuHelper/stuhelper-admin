<script setup lang="ts">
import type {
  AdminEntry,
  BatchPreview,
  BatchRequest,
  Decision,
  Task,
} from './api';

import { computed, onBeforeUnmount, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { useEventListener, useMediaQuery } from '@vueuse/core';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  DatePicker,
  Drawer,
  Form,
  FormItem,
  List,
  ListItem,
  Select,
  Space,
  Table,
  Tag,
} from 'ant-design-vue';

import { ApiError } from '#/shared/api/errors';
import { useScopedQuery, useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useDateTimeInput, wallTimeFormat } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stateColor } from '#/shared/ui/state-color';

import { pageSize, useAcademicAdmin } from './api';
import { useCampusId } from './campus';
import CampusPending from './CampusPending.vue';
import CategoryCounts from './CategoryCounts.vue';
import CommunityModerationPanel from './CommunityModerationPanel.vue';
import DecisionPanel from './DecisionPanel.vue';
import TeacherHomepageComplaintPanel from './TeacherHomepageComplaintPanel.vue';
import { violationCategories } from './violationCategories';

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
const format = useFormat();
const { invalid, toInstant, zone } = useDateTimeInput();
const errorText = useErrorText();
const api = useAcademicAdmin();
const school = useCampusId();
const compactFilters = useMediaQuery('(max-width: 767px)');
const splitPane = useMediaQuery('(min-width: 1024px)');
const categoryCounts = useTemplateRef('categoryCounts');
const decisionPanel = useTemplateRef('decisionPanel');
const selectedQuery = useOptionalRouteQuery('selected', '', 'replace');
const stateQuery = useOptionalRouteQuery('state', props.mode === 'queue' ? 'waiting' : '', 'replace');
const kindQuery = useOptionalRouteQuery('type', '', 'replace');
const taskKindQuery = useOptionalRouteQuery('task_kind', '', 'replace');
const categoryQuery = useOptionalRouteQuery('category', '', 'replace');
const fromQuery = useOptionalRouteQuery('from', '', 'replace');
const untilQuery = useOptionalRouteQuery('until', '', 'replace');
function parseQueueStateQuery(value: string): string {
  if (value === 'all') return '';
  return value || 'waiting';
}
const filters = reactive({
  state: props.mode === 'queue' ? parseQueueStateQuery(stateQuery.value) : stateQuery.value || '',
  kind: kindQuery.value || '',
  taskKind: taskKindQuery.value || '',
  category: categoryQuery.value || '',
  range: (fromQuery.value && untilQuery.value
    ? [fromQuery.value, untilQuery.value]
    : undefined) as [string, string] | undefined,
});
let syncingFromUrl = false;
watch(
  () => [filters.state, filters.kind, filters.taskKind, filters.category, filters.range?.[0] ?? '', filters.range?.[1] ?? ''] as const,
  ([st, kd, tk, cat, fr, un]) => {
    if (props.mode !== 'queue' || syncingFromUrl) return;
    stateQuery.value = st === '' ? 'all' : st;
    kindQuery.value = kd;
    taskKindQuery.value = tk;
    categoryQuery.value = cat;
    fromQuery.value = fr;
    untilQuery.value = un;
  },
);
watch(
  [stateQuery, kindQuery, taskKindQuery, categoryQuery, fromQuery, untilQuery],
  ([st, kd, tk, cat, fr, un]) => {
    if (props.mode !== 'queue') return;
    const nextState = parseQueueStateQuery(st);
    const nextRange: [string, string] | undefined = fr && un ? [fr, un] : undefined;
    const changed =
      filters.state !== nextState ||
      filters.kind !== kd ||
      filters.taskKind !== tk ||
      filters.category !== cat ||
      (filters.range?.[0] ?? '') !== (nextRange?.[0] ?? '') ||
      (filters.range?.[1] ?? '') !== (nextRange?.[1] ?? '');
    if (!changed) return;
    syncingFromUrl = true;
    filters.state = nextState;
    filters.kind = kd;
    filters.taskKind = tk;
    filters.category = cat;
    filters.range = nextRange;
    syncingFromUrl = false;
    if (school.value && !invalidRange.value) void rows.reload();
  },
);
const invalidRange = computed(() => invalid(...(filters.range ?? [])));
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

const maxSkippedEmptyPages = 5;
function selectedFilters() {
  const [from, until] = filters.range?.map(value => toInstant(value)) ?? [];
  return { ...filters, from, until };
}
let appliedFilters = selectedFilters();

const rows = useScopedInfiniteQuery<AdminEntry | Task>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationView", "rows"], async (after, signal) => {
  if (!school.value) return { items: [], next: '' };
  // Keep the submitted filters paired with their pagination cursor.
  if (!after) appliedFilters = selectedFilters();
  if (props.mode === 'queue') {
    const { from, until } = appliedFilters;
    const query = {
      school_id: school.value,
      state: appliedFilters.state,
      kind: appliedFilters.taskKind,
      category: appliedFilters.category,
      content_kind: appliedFilters.kind,
      from,
      until,
      after,
      limit: pageSize,
    };
    if (query.content_kind === 'teacher_homepage') {
      const page = await api.taskPage(query, signal);
      return { items: page.items, next: page.next_cursor };
    }
    let cursor = after;
    for (let step = 0; step < maxSkippedEmptyPages; step++) {
      const page = await api.taskPage(
        { ...query, after: cursor, include_teacher_homepage: true },
        signal,
      );
      const next = page.next_cursor;
      // Resource reviews have their own queue.
      const visible = page.items.filter((task) => task.content_kind !== 'resource');
      if (visible.length > 0 || !next || next === cursor) {
        return { items: visible, next };
      }
      cursor = next;
    }
    return { items: [], next: cursor };
  }
  const page = await api.entries(
    {
      school_id: school.value,
      kind: appliedFilters.kind,
      state: appliedFilters.state,
      after,
      limit: pageSize,
    },
    signal,
  );
  return { items: page.items, next: page.next };
}, {
  onDenied: () => {
    selected.value = undefined;
    chosen.value = [];
  },
});
const tasks = computed(() =>
  rows.items.value.filter((row): row is Task => 'submission' in row),
);
const entries = computed(() =>
  rows.items.value.filter((row): row is AdminEntry => 'input' in row),
);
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
    window.confirm(t(panelUncertain.value ? 'page.common.leaveUncertain' : 'page.common.leaveUnsaved'))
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
const pendingReceipts = new Map<string, { controller: AbortController; timer?: ReturnType<typeof setTimeout> }>();

function stopReceiptPoll(taskId: string) {
  const entry = pendingReceipts.get(taskId);
  if (!entry) return;
  if (entry.timer) clearTimeout(entry.timer);
  entry.controller.abort();
  pendingReceipts.delete(taskId);
}

function trackPendingReceipt(task: Task) {
  stopReceiptPoll(task.id);
  const controller = new AbortController();
  const state = { controller, timer: undefined as ReturnType<typeof setTimeout> | undefined };
  pendingReceipts.set(task.id, state);
  let attempts = 0;
  const poll = () => {
    state.timer = setTimeout(async () => {
      attempts += 1;
      try {
        const latest = await api.task(task.id, controller.signal);
        if (controller.signal.aborted) return;
        if (latest.state !== 'decided') {
          lastResult.value = `${t(`page.moderation.taskKind.${latest.submission.kind}`)} · ${t(`page.moderation.taskState.${latest.state}`)}`;
          stopReceiptPoll(task.id);
          void refreshQueue();
          return;
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        // Stop immediately on terminal auth/not-found failures; retry transient 5xx/network errors.
        if (error instanceof ApiError && (error.status === 401 || error.status === 403 || error.status === 404)) {
          stopReceiptPoll(task.id);
          return;
        }
      }
      if (attempts < 6 && !controller.signal.aborted) {
        poll();
      } else {
        stopReceiptPoll(task.id);
      }
    }, 2500);
  };
  poll();
}

let resolveSelectionController: AbortController | undefined;
onBeforeUnmount(() => {
  resolveSelectionController?.abort();
  for (const taskId of [...pendingReceipts.keys()]) stopReceiptPoll(taskId);
});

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
function open(target: Selection) {
  if (selected.value && !canLeave()) return;
  selected.value = target;
  if (props.mode === 'queue') {
    selectedQuery.value = target.taskId ?? target.entryId ?? '';
  }
}
function close() {
  if (canLeave()) {
    selected.value = undefined;
    if (props.mode === 'queue') selectedQuery.value = '';
  }
}
watch(
  () => [rows.items.value, rows.status.value, selectedQuery.value, school.value] as const,
  ([items, status, queryId, schoolId]) => {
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
      resolveSelectionController?.abort();
      selected.value = targetOf(match);
    } else if (schoolId && status === 'ready') {
      resolveSelectionController?.abort();
      const controller = new AbortController();
      resolveSelectionController = controller;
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

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return target.isContentEditable || Boolean(target.closest('[contenteditable="true"], .ant-modal-root'));
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (!props.active || props.mode !== 'queue' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (isEditableElement(event.target)) return;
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
  } else if (key === 'a' && selected.value && !selected.value.teacherHomepage && !selected.value.community) {
    event.preventDefault();
    decisionPanel.value?.quickApprove();
  } else if (key === 'r' && selected.value && !selected.value.teacherHomepage && !selected.value.community) {
    event.preventDefault();
    decisionPanel.value?.focusReject();
  } else if (event.key === ' ' && selected.value && !selected.value.teacherHomepage && !selected.value.community) {
    event.preventDefault();
    decisionPanel.value?.togglePreviewZoom();
  }
});
function pending(busy: boolean, dirty: boolean, uncertain = false) {
  panelBusy.value = busy;
  panelDirty.value = dirty;
  panelUncertain.value = uncertain;
}

// Batch decisions: preview each item first, then apply with the preview token.
const batch = useMutation();
const chosen = ref<string[]>([]);
const batchAction = ref<Decision['action']>('hide');
interface BatchTarget {
  action: Decision['action'];
  title: string;
}
function describeBatch(result: BatchPreview, targets: Map<string, BatchTarget>) {
  return result.items.map((item) => ({ ...item, target: targets.get(item.id) }));
}
const completed = shallowRef<ReturnType<typeof describeBatch>>();
const preview = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationView", "preview"], async (signal) => {
  const { value: action } = batchAction;
  const selection = chosen.value.map((id) => {
    const task = tasks.value.find((item) => item.id === id);
    if (
      task?.state !== 'waiting' ||
      task.content_kind === 'teacher_homepage' ||
      isCommunityKind(task.content_kind)
    ) {
      throw new ApiError('invalid_input');
    }
    return { id, revision: task.revision, objectId: task.submission.object_id };
  });
  const items: BatchRequest['items'] = [];
  const targets = new Map<string, BatchTarget>();
  for (const { id, revision, objectId } of selection) {
    const entry = await api.entry(objectId, signal);
    signal.throwIfAborted();
    items.push({
      id,
      revision,
      decision: { object_id: entry.id, revision: entry.revision, action },
    });
    targets.set(id, { action, title: entry.input.title || entry.id });
  }
  const result = await api.previewBatch({ items }, crypto.randomUUID(), signal);
  return {
    request: { items, preview_token: result.preview_token },
    rows: describeBatch(result, targets),
    targets,
  };
});
const previewing = computed(() => preview.status.value === 'loading');
const batchRows = computed(() => completed.value ?? preview.data.value?.rows);
watch([chosen, batchAction], () => {
  preview.clear();
  completed.value = undefined;
  batch.dismiss();
}, { flush: 'sync' });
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

async function applyBatch() {
  const draft = preview.data.value;
  if (!draft) return;
  await batch.run('batch', draft.request, async (value, key) => {
    const result = await api.applyBatch(value, key);
    if (preview.data.value !== draft) return;
    chosen.value = [];
    completed.value = describeBatch(result, draft.targets);
    void refreshQueue();
  });
}

function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
const stateOptions = computed(() =>
  (props.mode === 'queue'
    ? ['waiting', 'decided', 'applied', 'failed']
    : ['pending', 'published', 'hidden', 'deleted']
  ).map((value) => ({
    value,
    label: label(props.mode === 'queue' ? `page.moderation.taskState.${value}` : `page.moderation.state.${value}`),
  })),
);
const contentKindOptions = computed(() => {
  const options = ['course', 'mentor', 'reply'].map((value) => ({
    value,
    label: t(`page.moderation.kind.${value}`),
  }));
  if (props.mode === 'queue') {
    options.push(
      { value: 'teacher_homepage', label: t('page.teacherHomepage.moderation.kind') },
      { value: 'community_post', label: t('page.moderation.kind.community_post') },
      { value: 'community_comment', label: t('page.moderation.kind.community_comment') },
      { value: 'boya_material', label: t('page.moderation.kind.boya_material') },
    );
  }
  return options;
});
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
      <Card :bordered="false">
        <Form
          :layout="compactFilters ? 'vertical' : 'inline'"
          class="moderation-filters flex flex-wrap gap-y-3"
          @submit.prevent="!invalidRange && rows.reload()"
        >
          <FormItem :label="t('page.common.status')" html-for="moderationview-field-1">
            <Select
id="moderationview-field-1"
              v-model:value="filters.state"
              class="w-full md:w-40"
              :disabled="locked"
              :options="[
                { value: '', label: t('page.common.all') },
                ...stateOptions,
              ]"
            />
          </FormItem>
          <FormItem :label="t('page.moderation.contentKind')" html-for="moderationview-field-2">
            <Select
id="moderationview-field-2"
              v-model:value="filters.kind"
              class="w-full md:w-36"
              :disabled="locked"
              :options="[
                { value: '', label: t('page.common.all') },
                ...contentKindOptions,
              ]"
            />
          </FormItem>
          <template v-if="mode === 'queue'">
            <FormItem :label="t('page.moderation.taskType')" html-for="moderationview-field-3">
              <Select
id="moderationview-field-3"
                v-model:value="filters.taskKind"
                class="w-full md:w-36"
                :disabled="locked"
                :options="[
                  { value: '', label: t('page.common.all') },
                  ...[
                    'review',
                    'report',
                    'edit_request',
                    'delete_request',
                    'appeal',
                  ].map((value) => ({
                    value,
                    label: t(`page.moderation.taskKind.${value}`),
                  })),
                ]"
              />
            </FormItem>
            <FormItem :label="t('page.moderation.category')" html-for="moderationview-field-category">
              <Select
                id="moderationview-field-category"
                v-model:value="filters.category"
                class="w-full md:w-44"
                show-search
                option-filter-prop="label"
                :disabled="locked"
                :options="[
                  { value: '', label: t('page.common.all') },
                  ...violationCategories.map((value) => ({ value, label: t(`page.moderation.categories.${value}`) })),
                ]"
              />
            </FormItem>
            <FormItem
              :label="t('page.moderation.timeRange')"
              class="moderation-filters-wide max-w-full"
              :extra="t('page.common.timeZoneInput', { zone })"
              :help="invalidRange ? t('page.common.invalidWallTime', { zone }) : undefined"
              html-for="moderationview-field-4"
            >
              <DatePicker.RangePicker
                id="moderationview-field-4"
                v-model:value="filters.range"
                class="moderation-range w-full max-w-full md:w-auto"
                show-time
                :value-format="wallTimeFormat"
                :disabled="locked"
              />
            </FormItem>
          </template>
          <FormItem class="moderation-filters-wide">
            <Button
              type="primary"
              html-type="submit"
              :disabled="locked || !school || invalidRange"
              >
{{ t('page.common.search') }}
</Button>
          </FormItem>
        </Form>
      </Card>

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

      <Card
        v-if="mode === 'queue' && school && (chosen.length > 0 || completed)"
        :bordered="false"
        :title="t('page.moderation.batchTitle')"
      >
        <p class="text-muted-foreground mb-4 text-sm">
          {{
            t('page.moderation.batchHint', {
              count: format.number(chosen.length),
            })
          }}
        </p>
        <Form layout="vertical">
          <FormItem :label="t('page.moderation.action')" html-for="moderationview-field-5">
            <Select
id="moderationview-field-5"
              v-model:value="batchAction"
              :disabled="batch.busy.value || batch.uncertain.value"
              :options="
                [
                  'publish',
                  'hide',
                  'restore',
                  'delete',
                  'feature',
                  'unfeature',
                  'dismiss',
                ].map((value) => ({
                  value,
                  label: t(`page.moderation.actions.${value}`),
                }))
              "
            />
          </FormItem>
        </Form>
        <p v-if="preview.error.value" class="text-destructive mb-2" role="alert">
          {{ errorText(preview.error.value) }}
        </p>
        <List
          v-if="batchRows"
          size="small"
          bordered
          class="mb-4"
          :data-source="batchRows"
        >
          <template #renderItem="{ item }">
            <ListItem>
              <div class="flex w-full min-w-0 flex-wrap items-center gap-2">
                <div class="w-full min-w-0 break-words md:w-auto md:min-w-36 md:flex-1">
                  <div v-if="item.target">{{ item.target.title }}</div>
                  <span class="font-mono text-xs">{{ item.id }}</span>
                </div>
                <Tag v-if="item.target" class="max-w-full whitespace-normal">
                  {{ t(`page.moderation.actions.${item.target.action}`) }}
                </Tag>
                <Tag :color="item.code ? 'red' : 'green'" class="max-w-full whitespace-normal">
                  {{ label(`page.moderation.batchState.${item.state}`) }}
                </Tag>
                <span v-if="item.code" class="text-destructive break-words text-sm">{{ errorText(item.code) }}</span>
              </div>
            </ListItem>
          </template>
        </List>
        <MutationAlert
          :busy="batch.busy.value"
          :error="batch.error.value"
          :uncertain="batch.uncertain.value"
          @retry="batch.retry"
        />
        <Space class="mt-4" wrap>
          <Button
            :loading="previewing"
            :disabled="
              batch.busy.value ||
              batch.uncertain.value ||
              chosen.length === 0
            "
            @click="preview.reload"
            >
{{ t('page.moderation.previewBatch') }}
</Button>
          <Button
            v-if="preview.data.value"
            type="primary"
            :loading="batch.busy.value"
            :disabled="batch.busy.value || batch.uncertain.value"
            @click="applyBatch"
            >
{{ t('page.moderation.applyBatch') }}
</Button>
          <Button
            :disabled="batch.busy.value || batch.uncertain.value"
            @click="chosen = []"
            >
{{ t('page.common.cancel') }}
</Button>
        </Space>
      </Card>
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
      destroy-on-close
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

<style scoped>
.moderation-filters-wide :deep(.ant-form-item-control),
.moderation-range :deep(.ant-picker-input) {
  min-inline-size: 0;
}

@media (max-width: 767px) {
  .moderation-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
    gap: 0.75rem;
  }

  .moderation-filters > :deep(.ant-form-item) {
    min-inline-size: 0;
    margin-block-end: 0;
  }

  .moderation-filters-wide {
    grid-column: 1 / -1;
  }

  .moderation-range :deep(.ant-picker-input) {
    flex: 1 1 0;
  }
}
</style>
