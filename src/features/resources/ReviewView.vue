<script setup lang="ts">
import type { DecisionInput, Task } from '../academic/api';
import type { Resource, ResourceFile } from './api';

import { useEventListener } from '@vueuse/core';
import { computed, defineAsyncComponent, onBeforeUnmount, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { X as CloseIcon } from 'lucide-vue-next';
import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Select, Space, Table, Tag } from 'ant-design-vue';

import { errorCode } from '#/shared/api/errors';
import { isDeniedError, useLatestRequest, useMutation, useTask } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { usePagedSearch } from '#/shared/composables/pagination';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MaterialPreview from '#/shared/ui/MaterialPreview.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { isReviewShortcut } from '#/shared/ui/reviewShortcuts';
import { stateColor } from '#/shared/ui/state-color';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { useAcademicAdmin } from '../academic/api';
import { useCampusId } from '../academic/campus';
import CampusPending from '../academic/CampusPending.vue';
import CategoryCounts from '../academic/CategoryCounts.vue';
import TaskPollNotice from '../academic/TaskPollNotice.vue';
import { useTaskPoll } from '../academic/useTaskPoll';
import { violationCategories, type ViolationCategory } from '../academic/violationCategories';
import { attributeText, localName, pageSize, reviewPreviewLimit, useResourcesApi } from './api';

/**
 * Review queue for first uploads, corrections and new file versions. The
 * pending version is read and downloaded through the review endpoint; the
 * published version stays available until a decision is applied.
 */
const PdfPreview = defineAsyncComponent(() => import('./PdfPreview.vue'));
const previewTypes = new Set(['application/pdf', 'image/gif', 'image/jpeg', 'image/png', 'image/webp']);

const { t, te, locale } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const moderation = useAcademicAdmin();
const api = useResourcesApi();
const deciding = useMutation({ onDenied: denySelection });
const retrying = useMutation({ onDenied: denySelection });
const download = useTask({ onDenied: denySelection });
const previewLoad = useTask({ onDenied: denySelection });
const school = useCampusId();
const categoryCounts = useTemplateRef('categoryCounts');
const statusFilter = useTemplateRef<{ focus: () => void }>('statusFilter');
const decisionAction = useTemplateRef<{ focus: () => void }>('decisionAction');
const taskState = ref('waiting');
const categoryFilter = ref('');
const selectedQuery = useOptionalRouteQuery('selected', '', 'replace');
// The moderator's category is recorded with the decision; it starts from the reporter's choice.
const category = ref<ViolationCategory>();
const categoryOptions = computed(() => violationCategories.map((value) => ({ value, label: t(`page.moderation.categories.${value}`) })));
const selected = shallowRef<Task>();
const entry = shallowRef<Resource>();
const superseded = ref(false);
const opening = ref(false);
const drawerOpen = computed(() => opening.value || (!!selected.value && (superseded.value || !!entry.value)));
const openError = ref('');
const action = ref<DecisionInput['action']>();
const actions: Record<Task['submission']['kind'], DecisionInput['action'][]> = {
  appeal: ['restore', 'dismiss'],
  delete_request: ['delete', 'dismiss'],
  edit_request: [],
  report: ['hide', 'delete', 'dismiss'],
  review: ['publish', 'reject'],
};
const allowedActions = computed(() => selected.value ? actions[selected.value.submission.kind] : []);
const success = ref('');
const lastResult = ref('');
const autoNext = ref(true);
const preview = shallowRef<Blob>();
const previewFileID = ref('');
const imageUrl = ref('');
const selectionRequest = useLatestRequest();
let selection: ReturnType<typeof selectionRequest.start> | undefined;
let reviewTrigger: HTMLButtonElement | undefined;
let closingTrigger: HTMLButtonElement | undefined;

function taskCategory(task: Task) {
  return task.decision?.category ?? task.submission.category;
}

const hasDraft = computed(
  () =>
    selected.value?.state === 'waiting' &&
    (action.value !== allowedActions.value[0] ||
      category.value !== taskCategory(selected.value)),
);

function clearPreview() {
  if (imageUrl.value) URL.revokeObjectURL(imageUrl.value);
  imageUrl.value = '';
  preview.value = undefined;
  previewFileID.value = '';
}
onBeforeUnmount(clearPreview);

const tasks = usePagedSearch(
  () => ({ school_id: school.value, state: taskState.value, category: categoryFilter.value }),
  async (query, after, signal) => {
    const page = await moderation.taskPage({ ...query, content_kind: 'resource', after, limit: pageSize }, signal);
    return { items: page.items, next: page.next_cursor };
  },
  { onDenied: denySelection },
);
// Resource tasks reference "resource:<version id>".
const versionId = computed(() => selected.value?.submission.object_id.replace(/^resource:/, '') ?? '');
const version = computed(() => [entry.value?.proposal, entry.value?.current].find((value) => value?.id === versionId.value));
const attachments = computed(() => version.value?.files ?? (version.value?.file ? [version.value.file] : []));
const previewFile = computed(() => attachments.value.find((file) => file.version_id === previewFileID.value) ?? attachments.value[0]);
function previewable(file: ResourceFile) {
  return previewTypes.has(file.content_type);
}
const busy = computed(() => deciding.busy.value || deciding.uncertain.value || retrying.busy.value || retrying.uncertain.value);

const canLeave = useLeaveGuard(() => {
  if (deciding.uncertain.value || retrying.uncertain.value) {
    return t('page.common.leaveUncertain');
  }
  return busy.value || hasDraft.value ? t('page.common.leaveUnsaved') : '';
});

const label = (key: string) =>
  te(key) ? t(key) : (key.split('.').at(-1) ?? '');

const poller = useTaskPoll({
  task: selected,
  isPaused: () => busy.value,
  fetchTask: (id, signal) => moderation.task(id, signal),
  onSettled: async (current) => {
    const statusText = `${version.value?.metadata.title ?? ''} · ${label(`page.moderation.taskState.${current.state}`)}`;
    lastResult.value = statusText;
    success.value = current.state === 'applied' ? statusText : '';
    const active = selection;
    if (!active || !versionId.value) return;
    await reloadVersion(active);
    if (active.isCurrent()) await tasks.reload();
  },
  onDenied: denySelection,
});

function clearSelection() {
  opening.value = false;
  previewLoad.clear();
  download.clear();
  selectionRequest.clear();
  selection = undefined;
  poller.resetPolls();
  clearPreview();
  selected.value = undefined;
  entry.value = undefined;
  superseded.value = false;
  category.value = undefined;
  success.value = '';
}

function denySelection(error?: unknown) {
  dismissReview();
  lastResult.value = '';
  openError.value = error ? errorCode(error) : 'forbidden';
}

watch(school, (nextSchool, previousSchool) => {
  if (previousSchool && previousSchool !== nextSchool) {
    dismissReview();
  } else {
    clearSelection();
  }
  lastResult.value = '';
  openError.value = '';
  tasks.clear();
  if (nextSchool) void tasks.search();
}, { immediate: true });

async function reloadVersion(active: NonNullable<typeof selection>) {
  try {
    const detail = await api.reviewVersion(versionId.value, active.signal);
    if (active.isCurrent()) entry.value = detail;
  } catch (error) {
    if (!active.isCurrent()) return;
    const code = errorCode(error);
    if (code === 'resource_version_superseded') {
      clearPreview();
      entry.value = undefined;
      superseded.value = true;
      return;
    }
    if (isDeniedError(error)) denySelection(error);
    else openError.value = code;
  }
}

function openFromRow(task: Task, event: MouseEvent) {
  reviewTrigger = event.currentTarget as HTMLButtonElement;
  closingTrigger = undefined;
  void open(task);
}

async function open(task: Task) {
  if (busy.value) return;
  const replacing = drawerOpen.value;
  clearSelection();
  opening.value = replacing;
  const active = selectionRequest.start();
  selection = active;
  deciding.dismiss();
  retrying.dismiss();
  openError.value = '';
  try {
    const current = await moderation.task(task.id, active.signal);
    if (!active.isCurrent()) return;
    if (current.school_id !== school.value || current.content_kind !== 'resource') {
      selectedQuery.value = '';
      clearSelection();
      openError.value = 'forbidden';
      return;
    }
    selected.value = current;
    selectedQuery.value = current.id;
    await reloadVersion(active);
    if (!active.isCurrent()) return;
    action.value = allowedActions.value[0];
    category.value = taskCategory(current);
  } catch (error) {
    if (!active.isCurrent()) return;
    if (isDeniedError(error)) denySelection(error);
    else openError.value = errorCode(error);
  } finally {
    if (active.isCurrent()) opening.value = false;
  }
}
function dismissReview() {
  if (drawerOpen.value) closingTrigger = reviewTrigger;
  reviewTrigger = undefined;
  selectedQuery.value = '';
  clearSelection();
}

async function close() {
  if (busy.value || !(await canLeave())) return;
  dismissReview();
}

function restoreReviewFocus(open: boolean) {
  if (open || !closingTrigger) return;
  const trigger = closingTrigger;
  closingTrigger = undefined;
  if (trigger.isConnected && !trigger.disabled) trigger.focus();
  else statusFilter.value?.focus();
}

async function fileInSelection<T>(load: (signal: AbortSignal) => Promise<T>) {
  const active = selection;
  if (!active) return;
  try {
    const result = await load(active.signal);
    if (active.isCurrent()) return result;
  } catch (error) {
    if (active.isCurrent()) throw error;
  }
}

async function togglePreview(file: ResourceFile) {
  if (previewLoad.busy.value) return;
  if (preview.value && previewFileID.value === file.version_id) {
    clearPreview();
    return;
  }
  const id = version.value?.id;
  if (!id || !previewable(file) || file.size > reviewPreviewLimit) return;
  clearPreview();
  previewFileID.value = file.version_id;
  const attachmentID = attachments.value.length > 1 ? file.version_id : undefined;
  const blob = await previewLoad.run(() =>
    fileInSelection((signal) => api.reviewFile(id, file.content_type, signal, attachmentID)),
  );
  if (!blob || previewFileID.value !== file.version_id) return;
  preview.value = blob;
  if (blob.type !== 'application/pdf') imageUrl.value = URL.createObjectURL(blob);
}

async function decide() {
  const task = selected.value;
  const current = entry.value;
  const choice = action.value;
  if (!task || !current || !choice || !allowedActions.value.includes(choice)) return;
  const body = { revision: task.revision, decision: {
      object_id: task.submission.object_id,
      revision: current.revision,
      action: choice,
      ...(category.value ? { category: category.value } : {}),
    } };
  const result = await deciding.run(`decide:${task.id}`, body, (value, key) => moderation.decide(task.id, value, key));
  if (result) await decided(result);
}
async function retryDecision() {
  const result = await deciding.retry();
  // The retried request returns the task of the original decision.
  if (result) await decided(result as Task);
}
async function retryDelivery() {
  const task = selected.value;
  if (!task) return;
  const result = await retrying.run(`retry:${task.id}`, { revision: task.revision }, (value, key) => moderation.retryTask(task.id, value, key));
  if (result) await decided(result);
}
async function retryOriginalDelivery() {
  const result = await retrying.retry();
  if (result) await decided(result as Task);
}
async function decided(task: Task) {
  const active = selection;
  if (!active || selected.value?.id !== task.id) return;
  // Remember the following row first: the decided row may leave this filter.
  const following = neighbour(1);
  selected.value = task;
  poller.resetPolls();
  lastResult.value = `${version.value?.metadata.title ?? ''} · ${label(`page.moderation.taskState.${task.state}`)}`;
  success.value = lastResult.value;
  void categoryCounts.value?.reload();
  await tasks.reload();
  if (!active.isCurrent() || !autoNext.value || task.state === 'failed') return;
  const nextTarget = following ?? tasks.items.value.find((row) => row.id !== task.id && row.state === 'waiting');
  if (nextTarget) await open(nextTarget);
}
function neighbour(step: number) {
  const rows = tasks.items.value;
  const index = rows.findIndex((row) => row.id === selected.value?.id);
  return index === -1 ? undefined : rows[index + step];
}
async function move(step: number) {
  const target = neighbour(step);
  if (!target || busy.value || !(await canLeave())) return;
  await open(target);
}
function save(file: ResourceFile) {
  const id = version.value?.id;
  if (!id) return;
  const attachmentID = attachments.value.length > 1 ? file.version_id : undefined;
  void download.run(() =>
    fileInSelection((signal) => api.downloadReviewFile(id, file.filename, file.size, signal, attachmentID)),
  );
}

watch(
  () => [tasks.items.value, tasks.status.value, selectedQuery.value, school.value] as const,
  ([items, status, queryId, schoolId]) => {
    if (!queryId || selected.value?.id === queryId) return;
    const match = items.find((item) => item.id === queryId);
    if (match) {
      void open(match);
    } else if (schoolId && status === 'ready') {
      void open({ id: queryId } as Task);
    }
  },
  { immediate: true },
);

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (opening.value || !isReviewShortcut(event)) return;
  const key = event.key.toLowerCase();
  if (key === 'j') {
    event.preventDefault();
    if (!selected.value) {
      const first = tasks.items.value[0];
      if (first) void open(first);
    } else {
      void move(1);
    }
  } else if (key === 'k') {
    event.preventDefault();
    if (!selected.value) {
      const first = tasks.items.value[0];
      if (first) void open(first);
    } else {
      void move(-1);
    }
  } else if (event.key === ' ' && drawerOpen.value && previewFile.value && previewable(previewFile.value)) {
    event.preventDefault();
    void togglePreview(previewFile.value);
  } else if (key === 'a' && drawerOpen.value && selected.value?.state === 'waiting' && !busy.value) {
    const approveAction = allowedActions.value.find((item) => item === 'publish' || item === 'restore');
    if (approveAction) {
      event.preventDefault();
      action.value = approveAction;
      void decide();
    }
  } else if (key === 'r' && drawerOpen.value && selected.value?.state === 'waiting' && !busy.value) {
    const rejectAction = allowedActions.value.find((item) => item === 'reject' || item === 'hide' || item === 'delete');
    if (rejectAction) {
      event.preventDefault();
      action.value = rejectAction;
      decisionAction.value?.focus();
    }
  }
});

const columns = computed(() => [
  { key: 'kind', title: t('page.moderation.taskType') },
  { key: 'category', title: t('page.moderation.category') },
  { key: 'reason', title: t('page.moderation.submissionNote'), ellipsis: true },
  { key: 'state', title: t('page.common.status') },
  { key: 'updated', title: t('page.common.updatedAt') },
  { key: 'action', title: t('page.common.operation') },
]);
// Ant Design Vue types table rows as Record<string, any>; each row comes from this page's typed data source.
</script>

<template>
  <AdminPage :title="t('page.resources.reviewTitle')" :description="t('page.resources.reviewIntro')">
    <div class="flex flex-col gap-3">
      <Alert v-if="lastResult" type="success" show-icon closable :message="lastResult" @close="lastResult = ''" />
      <Card :bordered="false">
        <Form layout="inline" class="flex flex-wrap gap-y-3" @submit.prevent="tasks.search()">
          <FormItem :label="t('page.common.status')" html-for="reviewview-field-1">
            <Select id="reviewview-field-1" ref="statusFilter" v-model:value="taskState" class="w-40" :options="['waiting', 'decided', 'applied', 'failed', 'cancelled'].map((value) => ({ value, label: label(`page.moderation.taskState.${value}`) }))" />
          </FormItem>
          <FormItem :label="t('page.moderation.category')" html-for="reviewview-field-category">
            <Select
              id="reviewview-field-category"
              v-model:value="categoryFilter"
              class="w-44"
              show-search
              option-filter-prop="label"
              :disabled="busy"
              :options="[{ value: '', label: t('page.common.all') }, ...categoryOptions]"
            />
          </FormItem>
          <FormItem>
            <Button type="primary" html-type="submit" :disabled="!school || busy">{{ t('page.common.search') }}</Button>
          </FormItem>
        </Form>
      </Card>
      <CampusPending v-if="!school" @ready="school = $event" />
      <CategoryCounts
        v-if="school"
        ref="categoryCounts"
        :school="school"
        :active="categoryFilter"
        @pick="(value) => { if (!busy) { categoryFilter = value; void tasks.search(); } }"
      />
      <Card v-if="school" :bordered="false">
        <LoadState v-if="tasks.items.value.length === 0" :status="tasks.status.value" :error="tasks.error.value" :empty="true" :empty-text="t('page.moderation.empty')" @retry="tasks.reload" />
        <template v-else>
          <Table :columns="columns" :data-source="tasks.items.value" :pagination="false" row-key="id" size="middle" :scroll="{ x: 640 }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'kind'">{{ label(`page.moderation.taskKind.${record.submission.kind}`) }}</template>
              <template v-else-if="column.key === 'category'">{{ (record.decision?.category ?? record.submission.category) ? label(`page.moderation.categories.${record.decision?.category ?? record.submission.category}`) : t('page.moderation.uncategorized') }}</template>
              <template v-else-if="column.key === 'reason'">{{ record.submission.reason === 'content_review' ? t('page.moderation.ruleReview') : record.submission.reason }}</template>
              <template v-else-if="column.key === 'state'"><Tag :color="stateColor(record.state)">{{ label(`page.moderation.taskState.${record.state}`) }}</Tag></template>
              <template v-else-if="column.key === 'updated'">{{ format.dateTime(record.updated_at) }}</template>
              <template v-else-if="column.key === 'action'"><Button type="link" size="small" :disabled="busy" @click="openFromRow(record as Task, $event)">{{ t('page.common.open') }}</Button></template>
            </template>
          </Table>
        </template>
        <LoadState v-if="tasks.items.value.length && tasks.error.value" status="error" :error="tasks.error.value" @retry="tasks.loadMore()" />
        <div v-if="tasks.next.value" class="mt-4 flex justify-center">
          <Button :loading="tasks.appending.value" @click="tasks.loadMore">{{ t('page.common.loadMore') }}</Button>
        </div>
        <p v-if="openError" class="text-destructive mt-2" role="alert">{{ errorText(openError) }}</p>
      </Card>
    </div>

    <Drawer
      :open="drawerOpen"
      :width="720"
      :title="t('page.resources.reviewDetail')"
      :closable="false"
      :mask-closable="false"
      @after-open-change="restoreReviewFocus"
      @close="close"
    >
      <template #extra>
        <Button type="text" class="!inline-flex items-center justify-center" :aria-label="t('page.common.close')" @click="close">
          <template #icon><CloseIcon :size="16" aria-hidden="true" /></template>
        </Button>
      </template>
      <p v-if="opening" role="status">{{ t('page.common.loading') }}</p>
      <div v-if="selected && superseded" class="flex flex-col gap-3">
        <Alert type="info" show-icon :message="t('page.resources.reviewVersionSuperseded')" />
        <Space wrap>
          <Tag :color="stateColor(selected.state)">{{ label(`page.moderation.taskState.${selected.state}`) }}</Tag>
          <span v-if="selected.decision">{{ label(`page.resources.reviewActions.${selected.decision.action}`) }}
            <template v-if="selected.decision.reason && selected.decision.reason !== selected.decision.action">
              · {{ t('page.moderation.decisionNote', { reason: selected.decision.reason }) }}
            </template></span>
        </Space>
      </div>
      <div v-if="selected && entry && version" class="flex flex-col gap-4">
        <Space wrap>
          <Checkbox v-model:checked="autoNext">{{ t('page.moderation.autoNext') }}</Checkbox>
          <Button size="small" :disabled="busy || !neighbour(-1)" @click="move(-1)">{{ t('page.moderation.previous') }}</Button>
          <Button size="small" :disabled="busy || !neighbour(1)" @click="move(1)">{{ t('page.moderation.next') }}</Button>
        </Space>
        <Descriptions :column="1" size="small" bordered>
          <DescriptionsItem :label="t('page.resources.title')">{{ version.metadata.title }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.resources.description')"><span class="whitespace-pre-wrap">{{ version.metadata.description || t('page.common.notProvided') }}</span></DescriptionsItem>
          <DescriptionsItem :label="t('page.resources.category')">{{ localName(version.category.names, locale) }}</DescriptionsItem>
          <DescriptionsItem v-for="field in version.category.fields" :key="field.key" :label="localName(field.names, locale)">{{ attributeText(field, version.metadata.attributes[field.key], locale) || t('page.common.notProvided') }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.resources.origin')">{{ t(`page.resources.originKind.${version.metadata.origin.kind}`) }}<template v-if="version.metadata.origin.source"> · {{ version.metadata.origin.source }}</template></DescriptionsItem>
          <DescriptionsItem v-if="version.metadata.origin.license" :label="t('page.resources.license')">{{ version.metadata.origin.license }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.moderation.category')">{{ (selected.decision?.category ?? selected.submission.category) ? label(`page.moderation.categories.${selected.decision?.category ?? selected.submission.category}`) : t('page.moderation.uncategorized') }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.resources.versionLabel')"><Tag :color="stateColor(version.state)">{{ t(`page.resources.versionState.${version.state}`) }}</Tag></DescriptionsItem>
          <DescriptionsItem v-for="file in attachments" :key="file.version_id" :label="t('page.resources.file')">
            <Space wrap>
              <span class="break-all">{{ file.filename }} · {{ format.bytes(file.size) }}</span>
              <Button
                v-if="previewable(file) && file.size <= reviewPreviewLimit"
                size="small"
                :aria-expanded="!!preview && previewFileID === file.version_id"
                :loading="previewLoad.busy.value && previewFileID === file.version_id"
                :aria-disabled="previewLoad.busy.value"
                @click="togglePreview(file)"
              >
                {{ t(preview && previewFileID === file.version_id ? 'page.resources.hidePreview' : 'page.resources.previewFile') }}
              </Button>
              <Button size="small" :disabled="download.busy.value" @click="save(file)">{{ t('page.resources.downloadFile') }}</Button>
            </Space>
          </DescriptionsItem>
        </Descriptions>
        <Alert v-if="selected.submission.reason !== 'content_review' || selected.submission.evidence.length > 0" type="info" :message="label(`page.moderation.taskKind.${selected.submission.kind}`)">
          <template #description>
            <p class="whitespace-pre-wrap">{{ selected.submission.reason }}</p>
            <p v-for="item in selected.submission.evidence" :key="item">{{ item }}</p>
          </template>
        </Alert>
        <Space wrap>
          <Tag :color="stateColor(selected.state)">{{ label(`page.moderation.taskState.${selected.state}`) }}</Tag>
          <span v-if="selected.decision" class="text-sm">{{ label(`page.resources.reviewActions.${selected.decision.action}`) }}
            <template v-if="selected.decision.reason && selected.decision.reason !== selected.decision.action">
              · {{ t('page.moderation.decisionNote', { reason: selected.decision.reason }) }}
            </template></span>
        </Space>
        <MaterialPreview
          v-if="previewFile && attachments.length === 1 && previewable(previewFile) && previewFile.size > reviewPreviewLimit"
          :content-type="previewFile.content_type"
          :label="previewFile.filename"
          :size="previewFile.size"
          :too-large="true"
        />
        <PdfPreview v-else-if="previewFile && preview?.type === 'application/pdf'" :file="preview" :filename="previewFile.filename" />
        <MaterialPreview
          v-else-if="previewFile && imageUrl"
          :content-type="previewFile.content_type"
          :label="previewFile.filename"
          :size="previewFile.size"
          :url="imageUrl"
        />
        <p v-else-if="previewFile && attachments.length === 1 && !previewable(previewFile)" class="text-muted-foreground text-xs">{{ t('page.resources.previewUnsupported') }}</p>
        <p v-if="download.error.value || previewLoad.error.value" class="text-destructive" role="alert">{{ errorText(download.error.value || previewLoad.error.value) }}</p>
        <TaskPollNotice v-if="selected.state === 'decided' && poller.needsRefresh.value" @refresh="poller.refresh" />
        <Form v-if="selected.state === 'waiting' || deciding.uncertain.value" layout="vertical" @submit.prevent="decide">
          <FormItem :label="t('page.moderation.action')" html-for="reviewview-field-2">
            <Select id="reviewview-field-2" ref="decisionAction" v-model:value="action" :disabled="busy" :options="allowedActions.map((value) => ({ value, label: t(`page.resources.reviewActions.${value}`) }))" @keydown.esc="stopExpandedSelectEscape" />
          </FormItem>
          <FormItem :label="t('page.moderation.category')" html-for="reviewview-field-decision-category">
            <Select
              id="reviewview-field-decision-category"
              v-model:value="category"
              show-search
              option-filter-prop="label"
              allow-clear
              :options="categoryOptions"
              :placeholder="t('page.moderation.uncategorized')"
              :disabled="busy"
              @keydown.esc="stopExpandedSelectEscape"
            />
          </FormItem>
          <MutationAlert :busy="deciding.busy.value" :error="deciding.error.value" :uncertain="deciding.uncertain.value" :success="success" @retry="retryDecision" />
          <Button class="mt-3" type="primary" html-type="submit" :loading="deciding.busy.value" :disabled="deciding.uncertain.value || !action">{{ t('page.moderation.applyDecision') }}</Button>
        </Form>
        <template v-else>
          <MutationAlert :busy="retrying.busy.value" :error="retrying.error.value" :uncertain="retrying.uncertain.value" :success="success" @retry="retryOriginalDelivery" />
          <Button v-if="selected.state === 'failed'" :loading="retrying.busy.value" @click="retryDelivery">{{ t('page.moderation.retryDelivery') }}</Button>
        </template>
      </div>
    </Drawer>
  </AdminPage>
</template>
