<script setup lang="ts">
import type { AttributionPreview, CatalogObject, DecisionInput, Task } from './api';

import { useEventListener } from '@vueuse/core';
import {
  computed,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch, useId,
} from 'vue';

import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Checkbox,
  Form,
  FormItem,
  Modal,
  Select,
  Space,
  Textarea,
} from 'ant-design-vue';

import { ApiError, errorCode } from '#/shared/api/errors';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';
import DecisionSummary from './DecisionSummary.vue';

import { useAcademicAdmin } from './api';
import TaskPollNotice from './TaskPollNotice.vue';
import DecisionHistory from './DecisionHistory.vue';
import { useTaskPoll } from './useTaskPoll';
import { violationCategories, type ViolationCategory } from './violationCategories';
const _instanceId = useId();

/**
 * Review one entry, optionally through an existing moderation task. A decision
 * is saved first and applied by the content module afterwards; the panel shows
 * "applied" only once the task reports it.
 */
const props = withDefaults(
  defineProps<{ entryId?: string; schoolId: string; taskId?: string }>(),
  { entryId: undefined, taskId: undefined },
);
const emit = defineEmits<{
  changed: [];
  decided: [message: string, result?: Task];
  pending: [busy: boolean, dirty: boolean];
}>();

const { t } = useI18n();
const api = useAcademicAdmin();
const opening = useMutation();
const deciding = useMutation();
const retrying = useMutation();
const task = shallowRef<Task>();
const action = ref<DecisionInput['action']>();
const body = ref('');
// The moderator's category takes precedence; it starts from the first category the reporter chose.
const category = ref<'' | ViolationCategory>('');
const categoryOptions = computed(() => violationCategories.map((value) => ({ value, label: t(`page.moderation.categories.${value}`) })));
const signed = ref(false);
const teachers = ref<string[]>([]);
const attribution = shallowRef<AttributionPreview>();
const previewingAttribution = ref(false);
const attributionError = ref('');
let previewSequence = 0;
const success = ref('');
const showDiff = ref(true);
const previewZoomOpen = ref(false);
const baseline = ref('');
const form = () =>
  JSON.stringify([
    action.value,
    body.value,
    category.value,
    signed.value,
    teachers.value,
  ]);
const dirty = computed(
  () => baseline.value !== '' && baseline.value !== form(),
);
const busy = computed(
  () => opening.busy.value || deciding.busy.value || retrying.busy.value,
);
const uncertain = computed(
  () =>
    opening.uncertain.value ||
    deciding.uncertain.value ||
    retrying.uncertain.value,
);

const data = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "DecisionPanel", "data", _instanceId], async (signal) => {
  const taskId = task.value?.id ?? props.taskId;
  const record = taskId ? await api.task(taskId, signal) : undefined;
  if (record && (record.school_id !== props.schoolId || record.content_kind === 'resource')) {
    throw new ApiError('forbidden');
  }
  const entryId = record?.submission.object_id ?? props.entryId;
  if (!entryId) throw new ApiError('invalid_input');
  const entry = await api.entry(entryId, signal);
  // A task must not open content outside the selected school.
  if (entry.school_id !== props.schoolId) throw new ApiError('forbidden');
  const [teachers, objects] = await Promise.all([
    entry.input.kind === 'course' && entry.input.term_id
      ? api.options(
          {
            kind: 'teacher',
            course_id: entry.input.target_id,
            term_id: entry.input.term_id,
            school_id: entry.school_id,
          },
          signal,
        ).catch((error: unknown) => {
          // Teaching-directory eligibility and school moderation are independent.
          if (error instanceof ApiError && error.status === 403) return undefined;
          throw error;
        })
      : Promise.resolve([]),
    api
      .lookup([entry.input.target_id, entry.input.term_id], signal)
      .catch(() => new Map<string, CatalogObject>()),
  ]);
  if (teachers === undefined) {
    // A revoked moderation grant must still clear the detail after a roster denial.
    const authorizedEntry = await api.entry(entryId, signal);
    if (authorizedEntry.school_id !== props.schoolId) throw new ApiError('forbidden');
    return { entry: authorizedEntry, objects, task: record, teachers };
  }
  return { entry, objects, task: record, teachers };
});
const entry = computed(() => data.data.value?.entry);
const targetLabel = computed(() => {
  const current = entry.value;
  if (!current) return '';
  const found = data.data.value?.objects.get(current.input.target_id);
  if (!found) return current.input.target_id;
  return found.code ? `${found.name} (${found.code})` : found.name;
});
const termLabel = computed(() => {
  const termId = entry.value?.input.term_id;
  if (!termId) return '';
  return data.data.value?.objects.get(termId)?.name ?? termId;
});
async function load(preserve = false) {
  await data.reload();
  const result = data.data.value;
  if (!result) return;
  task.value = result.task;
  if (preserve) return;
  opening.dismiss();
  deciding.dismiss();
  retrying.dismiss();
  action.value = undefined;
  body.value = result.task?.submission.proposed_body || result.entry.input.body;
  category.value = result.task?.decision?.category ?? result.task?.submission.category ?? '';
  signed.value = !result.entry.anonymous;
  teachers.value = [...(result.entry.input.teacher_ids ?? [])];
  baseline.value = form();
}

const actions = computed<DecisionInput['action'][]>(() => {
  const current = entry.value;
  if (!current) return [];
  if (task.value?.submission.append_id) return ['approve_append', 'reject_append'];
  const values: DecisionInput['action'][] = [];
  if (current.state === 'pending' || current.review_requested) values.push('publish');
  if (current.state === 'published')
    values.push('hide', current.featured ? 'unfeature' : 'feature');
  if (current.state === 'hidden' || current.state === 'deleted')
    values.push('restore');
  values.push('edit', 'identity');
  if (current.input.kind === 'course' && current.input.term_id && data.data.value?.teachers) values.push('reassign');
  if (current.state !== 'deleted') values.push('delete');
  if (task.value) values.push('dismiss');
  return values;
});
const editable = computed(
  () =>
    !task.value ||
    task.value.state === 'waiting' ||
    deciding.uncertain.value ||
    opening.uncertain.value,
);
const teacherNames = computed(
  () =>
    new Map(
      (data.data.value?.teachers ?? []).map((item) => [item.id, item.name]),
    ),
);

watch([action, teachers, () => entry.value?.id, () => entry.value?.revision], () => {
  previewSequence++;
  attribution.value = undefined;
  attributionError.value = '';
  previewingAttribution.value = false;
}, { flush: 'sync' });
watch(
  () => [props.taskId, props.entryId, props.schoolId],
  () => {
    task.value = undefined;
    success.value = '';
    attributionError.value = '';
    opening.dismiss();
    deciding.dismiss();
    retrying.dismiss();
    void load();
  },
  { immediate: true },
);
watch(
  [busy, uncertain, dirty],
  () => emit('pending', busy.value || uncertain.value, dirty.value),
  { immediate: true },
);

async function inspectAttribution() {
  const current = entry.value;
  if (!current || previewingAttribution.value) return;
  const sequence = ++previewSequence;
  previewingAttribution.value = true;
  attribution.value = undefined;
  attributionError.value = '';
  try {
    const preview = await api.previewAttribution(
      current.id,
      { teacher_ids: [...teachers.value] },
      crypto.randomUUID(),
    );
    if (sequence !== previewSequence) return;
    if (preview.revision === current.revision) attribution.value = preview;
    else attributionError.value = 'revision_conflict';
  } catch (error) {
    if (sequence === previewSequence) attributionError.value = errorCode(error);
  } finally {
    if (sequence === previewSequence) previewingAttribution.value = false;
  }
}

async function decide() {
  const current = entry.value;
  const chosen = action.value;
  if (!current || !chosen || !canSubmit.value || busy.value) return;
  success.value = '';
  // A direct content action first opens a review task that records the decision.
  if (!task.value) {
    const opened = await opening.run(
      `open:${current.id}`,
      {
        object_id: current.id,
        kind: 'review' as const,
      },
      (value, key) => api.submitTask(value, key),
    );
    if (!opened) return;
    task.value = opened;
  }
  const open = task.value;
  const decision: DecisionInput = {
    object_id: current.id,
    ...(open.submission.append_id ? { append_id: open.submission.append_id } : {}),
    revision: current.revision,
    action: chosen,
    ...(category.value ? { category: category.value } : {}),
    ...(chosen === 'edit' ? { body: body.value } : {}),
    ...(chosen === 'identity' ? { author_handle: current.author_handle, signed: signed.value } : {}),
    ...(chosen === 'reassign'
      ? {
          teacher_ids: [...teachers.value],
          evidence_revision: attribution.value?.evidence_revision,
        }
      : {}),
  };
  const result = await deciding.run(
    `decide:${open.id}`,
    { revision: open.revision, decision },
    (value, key) => api.decide(open.id, value, key),
  );
  if (result) decided(result);
}

const canSubmit = computed(() => {
  const chosen = action.value;
  return !!chosen && !uncertain.value
    && (chosen !== 'edit' || !!body.value.trim())
    && (chosen !== 'reassign' || !!attribution.value);
});

async function retryOriginal() {
  if (opening.uncertain.value) {
    const opened = await opening.retry();
    // The retried request is the original task creation.
    if (opened) task.value = opened as Task;
    return;
  }
  const result = await deciding.retry();
  if (result) decided(result as Task);
}

function decided(result: Task) {
  task.value = result;
  baseline.value = form();
  poller.resetPolls();
  success.value = t(
    result.state === 'applied'
      ? 'page.moderation.decisionApplied'
      : 'page.moderation.decisionQueued',
  );
  emit('decided', `${t(`page.moderation.taskKind.${result.submission.kind}`)} · ${t(`page.moderation.taskState.${result.state}`)}`, result);
}

async function retryDelivery() {
  const open = task.value;
  if (!open) return;
  const result = await retrying.run(
    `retry:${open.id}`,
    { revision: open.revision },
    (value, key) => api.retryTask(open.id, value, key),
  );
  if (result) decided(result);
}

const poller = useTaskPoll({
  task,
  isPaused: () => busy.value || uncertain.value,
  fetchTask: (id, signal) => api.task(id, signal),
  onSettled: async (current) => {
    success.value =
      current.state === 'applied' ? t('page.moderation.decisionApplied') : '';
    await load(true);
    emit('changed');
  },
  onDenied: () => {
    task.value = undefined;
    data.clear();
  },
});

onBeforeUnmount(() => {
  emit('pending', false, false);
});

function quickApprove() {
  if (!editable.value || busy.value || !entry.value) return;
  let preferred: DecisionInput['action'][];
  if (task.value?.submission.append_id) {
    preferred = ['approve_append'];
  } else {
    switch (task.value?.submission.kind) {
      case 'edit_request':
        preferred = ['edit'];
        break;
      case 'appeal':
        preferred = ['restore', 'publish'];
        break;
      case 'review':
        preferred = ['publish'];
        break;
      case 'report':
        preferred = ['dismiss'];
        break;
      case 'delete_request':
        // Destructive deletion requests require explicit confirmation rather than quick-approve.
        return;
      default:
        preferred = entry.value.state === 'pending' ? ['publish'] : [];
        break;
    }
  }
  const chosen = preferred.find((candidate) => actions.value.includes(candidate));
  if (!chosen) return;
  action.value = chosen;
  void decide();
}

function focusReject() {
  if (!editable.value || busy.value || !entry.value) return;
  const preferred: DecisionInput['action'][] = ['reject_append', 'hide', 'delete'];
  const chosen = preferred.find((candidate) => actions.value.includes(candidate));
  if (chosen) action.value = chosen;
  const target =
    document.getElementById('decisionpanel-field-category') ??
    document.getElementById('decisionpanel-field-1');
  target?.focus();
}

function togglePreviewZoom() {
  if (!entry.value) return;
  previewZoomOpen.value = !previewZoomOpen.value;
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && previewZoomOpen.value) {
    event.preventDefault();
    previewZoomOpen.value = false;
  }
});

defineExpose({ dirty, busy, uncertain, quickApprove, focusReject, togglePreviewZoom });
</script>

<template>
  <div class="flex flex-col gap-4">
    <LoadState
      :status="data.status.value"
      :error="data.error.value"
      @retry="load(true)"
    >
      <template v-if="entry">
        <Alert
v-if="data.data.value?.teachers === undefined" type="warning" show-icon
          :message="t('page.moderation.teacher')" :description="t('page.errors.forbidden')"
/>
        <DecisionSummary
          v-model:show-diff="showDiff"
          :entry="entry"
          :teacher-names="teacherNames"
          :target-label="targetLabel"
          :term-label="termLabel"
          :task="task"
          :retrying="retrying.busy.value"
          @retry="retryDelivery"
        />

        <TaskPollNotice v-if="task?.state === 'decided' && poller.needsRefresh.value" @refresh="poller.refresh" />
        <Form v-if="editable" layout="vertical" @submit.prevent="decide">
          <FormItem :label="t('page.moderation.action')" required html-for="decisionpanel-field-1">
            <Select
              id="decisionpanel-field-1"
              v-model:value="action"
              :disabled="busy || uncertain"
              :placeholder="t('page.common.choose')"
              :options="
                actions.map((value) => ({
                  value,
                  label: t(`page.moderation.actions.${value}`),
                }))
              "
              @keydown.esc="stopExpandedSelectEscape"
            />
          </FormItem>
          <p v-if="action" class="text-muted-foreground -mt-2 mb-4 text-sm">
            {{ t(`page.moderation.actionHint.${action}`) }}
          </p>
          <template v-if="action === 'reassign'">
            <FormItem :label="t('page.moderation.teacher')" html-for="decisionpanel-field-2">
              <Select
                id="decisionpanel-field-2"
                v-model:value="teachers"
                mode="multiple"
                allow-clear
                option-filter-prop="label"
                :disabled="busy || uncertain"
                :placeholder="t('page.moderation.noTeacher')"
                :options="(data.data.value?.teachers ?? []).map((item) => ({
                  value: item.id,
                  label: item.name,
                }))"
                @keydown.esc="stopExpandedSelectEscape"
              />
            </FormItem>
            <Space class="mb-4" wrap>
              <Button :disabled="busy || uncertain" :loading="previewingAttribution" @click="inspectAttribution">
                {{ t('page.moderation.previewAttribution') }}
              </Button>
              <span v-if="attribution">{{
                t('page.moderation.attributionResult', {
                  teachers:
                    attribution.teacher_ids
                      .map((id) => teacherNames.get(id) ?? id)
                      .join(', ') || t('page.moderation.noTeacher'),
                })
              }}</span>
              <span v-if="attributionError" class="text-destructive">{{
                t('page.moderation.attributionUnavailable')
              }}</span>
            </Space>
          </template>
          <FormItem
            v-if="action === 'edit'"
            :label="t('page.moderation.editedBody')"
            required
            html-for="decisionpanel-field-3"
          >
            <Textarea
              id="decisionpanel-field-3"
              v-model:value="body"
              :rows="8"
              :maxlength="16000"
              :disabled="busy || uncertain"
            />
          </FormItem>
          <FormItem v-if="action === 'identity'">
            <Checkbox v-model:checked="signed" :disabled="busy || uncertain">
              {{ t('page.moderation.signedIdentity') }}
            </Checkbox>
          </FormItem>
          <FormItem :label="t('page.moderation.category')" html-for="decisionpanel-field-category">
            <Select
              id="decisionpanel-field-category"
              v-model:value="category"
              show-search
              option-filter-prop="label"
              allow-clear
              :options="categoryOptions"
              :placeholder="t('page.moderation.uncategorized')"
              :disabled="busy || uncertain"
              @keydown.esc="stopExpandedSelectEscape"
            />
          </FormItem>
          <MutationAlert
            :busy="busy"
            :error="opening.error.value || deciding.error.value"
            :uncertain="opening.uncertain.value || deciding.uncertain.value"
            :success="success"
            @retry="retryOriginal"
          />
          <Space class="mt-4" wrap>
            <Button
              type="primary"
              html-type="submit"
              :loading="busy"
              :disabled="!canSubmit"
            >
              {{ t('page.moderation.applyDecision') }}
            </Button>
            <Button
              v-if="deciding.error.value === 'conflict'"
              :disabled="busy"
              @click="load(true)"
            >
              {{ t('page.common.reloadCompare') }}
            </Button>
          </Space>
        </Form>
        <MutationAlert
          v-else
          :busy="busy"
          :error="retrying.error.value"
          :uncertain="retrying.uncertain.value"
          :success="success"
          @retry="retrying.retry"
        />

        <DecisionHistory v-model:show-diff="showDiff" :entry="entry" />
      </template>
    </LoadState>
    <Modal
      v-model:open="previewZoomOpen"
      :footer="null"
      :width="760"
      :title="entry?.input.title || t('page.moderation.detailTitle')"
    >
      <div
        v-if="entry"
        class="max-h-[70vh] overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed"
        data-testid="moderation-preview-modal"
      >
        {{ entry.input.body }}
      </div>
    </Modal>
  </div>
</template>
