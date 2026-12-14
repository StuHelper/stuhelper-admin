<script setup lang="ts">
import type { CommunityAdminEntry, DecisionInput, Task } from './api';
import type { ViolationCategory } from './violationCategories';

import { computed, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useEventListener } from '@vueuse/core';

import {
  Alert,
  Button,
  Descriptions,
  DescriptionsItem,
  Form,
  FormItem,
  Modal,
  Select,
  Space,
  Tag,
} from 'ant-design-vue';

import { ApiError } from '#/shared/api/errors';
import { useMutation, useScopedQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stateColor } from '#/shared/ui/state-color';

import { useAcademicAdmin } from './api';
import TaskPollNotice from './TaskPollNotice.vue';
import { useTaskPoll } from './useTaskPoll';
import { violationCategories } from './violationCategories';

const _instanceId = useId();
const communityKinds = new Set(['community_post', 'community_comment', 'boya_material']);

const props = defineProps<{ schoolId: string; taskId: string }>();
const emit = defineEmits<{
  changed: [];
  decided: [message: string, result?: Task];
  pending: [busy: boolean, dirty: boolean, uncertain: boolean];
}>();

const { t, te } = useI18n();
const format = useFormat();
const api = useAcademicAdmin();

const task = shallowRef<Task>();
const action = ref<'delete' | 'dismiss' | 'hide' | 'publish' | 'restore'>();
const category = ref<ViolationCategory>();
const initialCategory = ref<ViolationCategory>();
const pollDenied = ref(false);

const previewOpen = ref(false);
const imageUrls = ref<Record<string, string>>({});
let mediaController: AbortController | undefined;

function revokeAllImages() {
  previewOpen.value = false;
  mediaController?.abort();
  mediaController = undefined;
  for (const url of Object.values(imageUrls.value)) {
    URL.revokeObjectURL(url);
  }
  imageUrls.value = {};
}

async function loadImages(entry: CommunityAdminEntry | undefined) {
  revokeAllImages();
  if (!entry) return;
  const refs = new Set<string>();
  for (const refId of entry.images ?? []) {
    if (refId) refs.add(refId);
  }
  if (entry.check_in_attachment?.image) refs.add(entry.check_in_attachment.image);
  if (entry.check_out_attachment?.image) refs.add(entry.check_out_attachment.image);
  if (refs.size === 0) return;

  const controller = new AbortController();
  mediaController = controller;
  const loaded: Record<string, string> = {};
  await Promise.all(
    [...refs].map(async (refId) => {
      try {
        const blob = await api.communityMedia(refId, controller.signal);
        if (controller.signal.aborted) return;
        loaded[refId] = URL.createObjectURL(blob);
      } catch {
        // Ignore individual image failures so the moderator can still inspect text and decide.
      }
    }),
  );
  if (controller.signal.aborted) {
    for (const url of Object.values(loaded)) URL.revokeObjectURL(url);
    return;
  }
  imageUrls.value = loaded;
}

const data = useScopedQuery(
  (s) => [
    s.principalId ?? 'anon',
    s.schoolId ?? 'global',
    'academic',
    'CommunityModerationPanel',
    'data',
    _instanceId,
  ],
  async (signal) => {
    const record = await api.task(props.taskId, signal);
    if (record.school_id !== props.schoolId) throw new ApiError('forbidden');
    if (!record.content_kind || !communityKinds.has(record.content_kind)) {
      throw new ApiError('incompatible');
    }
    const objectId = record.submission.object_id;
    const rawId = objectId.startsWith('community:') ? objectId.slice('community:'.length) : objectId;
    if (!rawId) throw new ApiError('incompatible');
    try {
      const entry = await api.adminCommunityEntry(rawId, signal);
      if (entry.school_id !== props.schoolId) throw new ApiError('forbidden');
      return { record, entry, rawId };
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return { record, entry: undefined, rawId };
      }
      throw error;
    }
  },
  {
    onDenied: () => {
      task.value = undefined;
      revokeAllImages();
    },
  },
);

const mutation = useMutation({ onDenied: clear });
const needsReload = computed(() => ['conflict', 'not_found'].includes(mutation.error.value));
const entry = computed(() => data.data.value?.entry);
const dirty = computed(() => !!action.value || category.value !== initialCategory.value);
const locked = computed(() => mutation.busy.value || mutation.uncertain.value);

const canDecide = computed(
  () =>
    task.value?.state === 'waiting' ||
    (task.value?.state === 'failed' &&
      ['conflict', 'forbidden'].includes(task.value.error_code ?? '')),
);
const canRetryDelivery = computed(
  () => task.value?.state === 'failed' && task.value.error_code === 'unavailable',
);

const allowedActions = computed<('delete' | 'dismiss' | 'hide' | 'publish' | 'restore')[]>(() => {
  const kind = task.value?.submission.kind;
  if (!entry.value) {
    return kind === 'review' ? [] : ['dismiss'];
  }
  switch (kind) {
    case 'review': {
      return ['publish', 'hide', 'delete'];
    }
    case 'report': {
      return ['hide', 'delete', 'dismiss'];
    }
    case 'appeal': {
      return ['restore', 'dismiss'];
    }
    default: {
      return ['dismiss'];
    }
  }
});

const actionOptions = computed(() =>
  allowedActions.value.map((value) => ({
    value,
    label: t(`page.moderation.actions.${value}`),
  })),
);

const categoryOptions = computed(() =>
  violationCategories.map((value) => ({
    value,
    label: t(`page.moderation.categories.${value}`),
  })),
);

function label(key: string, fallback = '') {
  return te(key) ? t(key) : fallback || (key.split('.').at(-1) ?? '');
}

const authorLabel = computed(() => {
  const current = entry.value;
  if (!current) return '';
  if (current.anonymous || current.author.anonymous) {
    return t('page.moderation.communityAnonymous');
  }
  return current.author.display_name || t('page.common.notProvided');
});

function clear() {
  data.clear();
  task.value = undefined;
  revokeAllImages();
}

function resetForm(record: Task) {
  initialCategory.value = record.decision?.category ?? record.submission.category;
  category.value = initialCategory.value;
  action.value = undefined;
}

async function load() {
  pollDenied.value = false;
  await data.reload();
  const loaded = data.data.value;
  if (!loaded) {
    revokeAllImages();
    return;
  }
  task.value = loaded.record;
  if (!dirty.value || !canDecide.value) resetForm(loaded.record);
  if (action.value && !allowedActions.value.includes(action.value)) {
    action.value = undefined;
  }
  mutation.dismiss();
  void loadImages(loaded.entry);
}
void load();

watch(
  [locked, dirty, mutation.uncertain],
  () => emit('pending', locked.value, dirty.value, mutation.uncertain.value),
  { immediate: true },
);
onBeforeUnmount(() => {
  revokeAllImages();
  emit('pending', false, false, false);
});

const poller = useTaskPoll({
  task,
  isPaused: () => locked.value || data.status.value === 'loading',
  fetchTask: (id, signal) => api.task(id, signal),
  onSettled: async () => {
    await load();
    emit('changed');
  },
  onDenied: () => {
    clear();
    pollDenied.value = true;
  },
});

function shortcutAction(approve: boolean) {
  if (!entry.value || !canDecide.value || locked.value || needsReload.value ||
      data.status.value !== 'ready' || previewOpen.value) return;
  switch (task.value?.submission.kind) {
    case 'review': return approve ? 'publish' : 'hide';
    case 'report': return approve ? 'dismiss' : 'hide';
    case 'appeal': return approve ? 'restore' : 'dismiss';
    default: return;
  }
}

function quickApprove() {
  const next = shortcutAction(true);
  if (!next || !allowedActions.value.includes(next)) return;
  action.value = next;
  void decide();
}

function focusReject() {
  const next = shortcutAction(false);
  if (!next || !allowedActions.value.includes(next)) return;
  action.value = next;
  document.getElementById('community-moderation-category')?.focus();
}

function togglePreviewZoom() {
  if (entry.value && data.status.value === 'ready') previewOpen.value = !previewOpen.value;
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && previewOpen.value) {
    event.preventDefault();
    previewOpen.value = false;
  }
});

defineExpose({ quickApprove, focusReject, togglePreviewZoom });

async function decide() {
  const current = task.value;
  const chosen = action.value;
  if (!current || !canDecide.value || locked.value || !chosen || needsReload.value) return;
  if (!allowedActions.value.includes(chosen)) return;

  const decision: DecisionInput = {
    object_id: current.submission.object_id,
    revision: entry.value?.revision ?? current.object_revision,
    action: chosen,
    ...(category.value ? { category: category.value } : {}),
  };
  const result = await mutation.run(
    `decide:${current.id}`,
    { revision: current.revision, decision },
    (body, key) => api.decide(current.id, body, key),
  );
  if (result) decided(result);
}

async function retryDelivery() {
  const current = task.value;
  if (!current || !canRetryDelivery.value || locked.value || needsReload.value) return;
  const result = await mutation.run(
    `retry:${current.id}`,
    { revision: current.revision },
    (body, key) => api.retryTask(current.id, body, key),
  );
  if (result) decided(result);
}

async function retryOriginal() {
  const result = await mutation.retry();
  if (result) decided(result as Task);
}

function decided(result: Task) {
  task.value = result;
  resetForm(result);
  poller.resetPolls();
  if (result.state === 'applied') void load();
  const kindLabel = label(`page.moderation.kind.${result.content_kind ?? ''}`);
  emit('decided', `${kindLabel} · ${t(`page.moderation.taskState.${result.state}`)}`, result);
}
</script>

<template>
  <div class="flex flex-col gap-4" data-testid="community-moderation-panel">
    <LoadState :status="data.status.value" :error="data.error.value" @retry="load">
      <template v-if="data.data.value && task">
        <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
          <DescriptionsItem :label="t('page.moderation.contentKind')">
            {{ label(`page.moderation.kind.${task.content_kind ?? ''}`) }}
          </DescriptionsItem>
          <DescriptionsItem :label="t('page.common.status')">
            <Tag :color="stateColor(task.state)">{{ t(`page.moderation.taskState.${task.state}`) }}</Tag>
          </DescriptionsItem>
          <DescriptionsItem v-if="entry" :label="t('page.moderation.communityState')">
            <Tag :color="stateColor(entry.state)">{{ label(`page.moderation.communityStates.${entry.state}`, entry.state) }}</Tag>
          </DescriptionsItem>
          <DescriptionsItem v-if="entry" :label="t('page.common.revision')">
            {{ format.number(entry.revision) }}
          </DescriptionsItem>
          <DescriptionsItem v-if="entry" :label="t('page.moderation.communityAuthor')">
            {{ authorLabel }}
          </DescriptionsItem>
          <DescriptionsItem v-if="entry?.channel" :label="t('page.moderation.communityChannel')">
            {{ entry.zone ? `${entry.zone} / ${entry.channel}` : entry.channel }}
          </DescriptionsItem>
          <DescriptionsItem :label="t('page.moderation.communityObjectId')" :span="2">
            <bdi class="font-mono text-xs break-all">{{ task.submission.object_id }}</bdi>
          </DescriptionsItem>
        </Descriptions>

        <Alert
          v-if="!entry"
          type="warning"
          show-icon
          :message="t('page.moderation.communityMissing')"
        />

        <div v-else class="flex flex-col gap-3 rounded border p-3">
          <div v-if="entry.title" class="font-semibold break-words">
            {{ entry.title }}
          </div>
          <p v-if="entry.body" class="mb-0 whitespace-pre-wrap break-words text-sm">
            {{ entry.body }}
          </p>
          <Space v-if="entry.tags?.length" wrap size="small">
            <Tag v-for="tag in entry.tags" :key="tag">{{ `#${tag}` }}</Tag>
          </Space>
          <Space v-if="entry.attendance_tags?.length" wrap size="small">
            <Tag
              v-for="(att, idx) in entry.attendance_tags"
              :key="`${att.method}-${idx}`"
              color="blue"
            >
              {{ att.method }} · {{ att.stages.join(' / ') }}
            </Tag>
          </Space>

          <div v-if="entry.check_in_attachment" class="flex flex-col gap-1 text-xs">
            <strong>{{ t('page.moderation.communityCheckIn') }}</strong>
            <code v-if="entry.check_in_attachment.qr_payload" class="break-all">
              {{ entry.check_in_attachment.qr_payload }}
            </code>
            <img
              v-if="entry.check_in_attachment.image && imageUrls[entry.check_in_attachment.image]"
              :src="imageUrls[entry.check_in_attachment.image]"
              :alt="t('page.moderation.communityCheckIn')"
              class="max-h-64 max-w-full rounded border object-contain"
            />
          </div>

          <div v-if="entry.check_out_attachment" class="flex flex-col gap-1 text-xs">
            <strong>{{ t('page.moderation.communityCheckOut') }}</strong>
            <code v-if="entry.check_out_attachment.qr_payload" class="break-all">
              {{ entry.check_out_attachment.qr_payload }}
            </code>
            <img
              v-if="entry.check_out_attachment.image && imageUrls[entry.check_out_attachment.image]"
              :src="imageUrls[entry.check_out_attachment.image]"
              :alt="t('page.moderation.communityCheckOut')"
              class="max-h-64 max-w-full rounded border object-contain"
            />
          </div>

          <div v-if="entry.images?.length" class="flex flex-wrap gap-2">
            <template v-for="refId in entry.images" :key="refId">
              <img
                v-if="imageUrls[refId]"
                :src="imageUrls[refId]"
                :alt="entry.title || refId"
                class="max-h-48 max-w-full rounded border object-contain"
              />
            </template>
          </div>
        </div>

        <Alert type="info" :message="t(`page.moderation.taskKind.${task.submission.kind}`)">
          <template #description>
            <p v-if="task.submission.category">
              {{ t(`page.moderation.categories.${task.submission.category}`) }}
            </p>
            <p class="whitespace-pre-wrap break-words">
              {{
                task.submission.reason === 'content_review'
                  ? t('page.moderation.ruleReview')
                  : task.submission.reason
              }}
            </p>
            <p
              v-for="(item, index) in task.submission.evidence"
              :key="index"
              class="whitespace-pre-wrap break-words"
            >
              {{ item }}
            </p>
          </template>
        </Alert>

        <p v-if="task.decision" class="break-words">
          {{ t(`page.moderation.actions.${task.decision.action}`) }}
          <template v-if="task.decision.reason && task.decision.reason !== task.decision.action">
            · {{ t('page.moderation.decisionNote', { reason: task.decision.reason }) }}
          </template>
        </p>

        <TaskPollNotice
          v-if="task.state === 'decided' && poller.needsRefresh.value"
          @refresh="poller.refresh"
        />

        <Form v-if="canDecide && actionOptions.length > 0" layout="vertical" @submit.prevent="decide">
          <FormItem :label="t('page.moderation.action')" html-for="community-moderation-action" required>
            <Select
              id="community-moderation-action"
              v-model:value="action"
              :disabled="locked"
              :options="actionOptions"
              :placeholder="t('page.common.choose')"
            />
          </FormItem>
          <FormItem :label="t('page.moderation.category')" html-for="community-moderation-category">
            <Select
              id="community-moderation-category"
              v-model:value="category"
              show-search
              option-filter-prop="label"
              allow-clear
              :disabled="locked"
              :options="categoryOptions"
              :placeholder="t('page.moderation.uncategorized')"
            />
          </FormItem>
          <Button
            type="primary"
            html-type="submit"
            :loading="mutation.busy.value"
            :disabled="locked || !action || needsReload"
          >
            {{ t('page.moderation.applyDecision') }}
          </Button>
        </Form>

        <Button
          v-if="canRetryDelivery"
          :disabled="locked || needsReload"
          @click="retryDelivery"
        >
          {{ t('page.moderation.retryDelivery') }}
        </Button>
      </template>
    </LoadState>

    <Modal
      v-if="entry"
      v-model:open="previewOpen"
      :footer="null"
      :width="760"
      :title="entry.title || t('page.moderation.detailTitle')"
    >
      <div class="max-h-[70vh] overflow-y-auto whitespace-pre-wrap break-words" data-testid="moderation-preview-modal">
        <p v-if="entry.body">{{ entry.body }}</p>
        <p v-if="entry.check_in_attachment?.qr_payload">{{ t('page.moderation.communityCheckIn') }} {{ entry.check_in_attachment.qr_payload }}</p>
        <p v-if="entry.check_out_attachment?.qr_payload">{{ t('page.moderation.communityCheckOut') }} {{ entry.check_out_attachment.qr_payload }}</p>
        <img
          v-for="(url, id) in imageUrls"
          :key="id"
          :src="url"
          :alt="entry.title || t('page.moderation.detailTitle')"
          class="mb-2 max-w-full object-contain"
        />
      </div>
    </Modal>

    <MutationAlert
      :busy="mutation.busy.value"
      :error="pollDenied ? 'forbidden' : mutation.error.value"
      :uncertain="mutation.uncertain.value"
      @retry="retryOriginal"
    />
    <div v-if="needsReload">
      <Button :disabled="locked || data.status.value === 'loading'" @click="load">
        {{ t('page.common.reloadCompare') }}
      </Button>
    </div>
  </div>
</template>
