<script setup lang="ts">
import type { CommunityAdminEntry, DecisionInput, Task } from './api';
import type { ViolationCategory } from './violationCategories';

import { queryKeys } from '@stuhelper/sdk/query-keys';
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue';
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

type ModerationAction = 'delete' | 'dismiss' | 'hide' | 'publish' | 'restore';
interface ImageLoadState {
  status: 'loading' | 'ready' | 'error';
  url?: string;
}

const communityKinds = new Set(['community_post', 'community_comment', 'boya_material']);
const affirmativeActions = new Set<ModerationAction>(['publish', 'restore', 'dismiss']);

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
const action = ref<ModerationAction>();
const category = ref<ViolationCategory>();
const initialCategory = ref<ViolationCategory>();
const pollDenied = ref(false);

const previewOpen = ref(false);
const imageStates = ref<Record<string, ImageLoadState>>({});
const imageControllers = new Map<string, AbortController>();
let mediaGeneration = 0;

function revokeImageUrl(refId: string) {
  const existingUrl = imageStates.value[refId]?.url;
  if (existingUrl) {
    URL.revokeObjectURL(existingUrl);
  }
}

function revokeAllImages() {
  mediaGeneration++;
  previewOpen.value = false;
  for (const controller of imageControllers.values()) {
    controller.abort();
  }
  imageControllers.clear();
  for (const state of Object.values(imageStates.value)) {
    if (state.url) URL.revokeObjectURL(state.url);
  }
  imageStates.value = {};
}

async function fetchSingleImage(refId: string, gen: number) {
  imageControllers.get(refId)?.abort();
  const controller = new AbortController();
  imageControllers.set(refId, controller);
  revokeImageUrl(refId);
  imageStates.value = {
    ...imageStates.value,
    [refId]: { status: 'loading' },
  };
  try {
    const blob = await api.communityMedia(refId, controller.signal);
    if (controller.signal.aborted || gen !== mediaGeneration) return;
    const url = URL.createObjectURL(blob);
    if (controller.signal.aborted || gen !== mediaGeneration) {
      URL.revokeObjectURL(url);
      return;
    }
    // Keep status 'loading' until the browser decodes the image via @load/@error.
    imageStates.value = {
      ...imageStates.value,
      [refId]: { status: 'loading', url },
    };
  } catch {
    if (controller.signal.aborted || gen !== mediaGeneration) return;
    imageStates.value = {
      ...imageStates.value,
      [refId]: { status: 'error' },
    };
  } finally {
    if (imageControllers.get(refId) === controller) {
      imageControllers.delete(refId);
    }
  }
}

function onImageLoad(refId: string, loadedUrl: string) {
  const current = imageStates.value[refId];
  if (!current || current.url !== loadedUrl || current.status === 'ready') return;
  imageStates.value = {
    ...imageStates.value,
    [refId]: { status: 'ready', url: loadedUrl },
  };
}

function onImageError(refId: string, failedUrl: string) {
  const current = imageStates.value[refId];
  if (!current || current.url !== failedUrl) return;
  URL.revokeObjectURL(failedUrl);
  imageStates.value = {
    ...imageStates.value,
    [refId]: { status: 'error' },
  };
}

function collectDeclaredImageRefs(currentEntry: CommunityAdminEntry | undefined): string[] {
  if (!currentEntry) return [];
  const refs: string[] = [];
  if (currentEntry.check_in_attachment?.image) {
    refs.push(currentEntry.check_in_attachment.image);
  }
  if (currentEntry.check_out_attachment?.image) {
    refs.push(currentEntry.check_out_attachment.image);
  }
  for (const refId of currentEntry.images ?? []) {
    if (refId) refs.push(refId);
  }
  return refs;
}

async function loadImages(currentEntry: CommunityAdminEntry | undefined) {
  revokeAllImages();
  const refs = collectDeclaredImageRefs(currentEntry);
  if (refs.length === 0) return;

  const uniqueRefs = [...new Set(refs)];
  const gen = mediaGeneration;
  const initialStates: Record<string, ImageLoadState> = {};
  for (const refId of uniqueRefs) {
    initialStates[refId] = { status: 'loading' };
  }
  imageStates.value = initialStates;

  await Promise.all(uniqueRefs.map((refId) => fetchSingleImage(refId, gen)));
}

function retryImage(refId: string) {
  if (!entry.value || !declaredImageRefs.value.includes(refId)) return;
  void fetchSingleImage(refId, mediaGeneration);
}

const taskQuery = useScopedQuery(
  (scope) => queryKeys.moderation.task(scope, props.taskId),
  async (signal) => {
    const record = await api.task(props.taskId, signal);
    if (record.school_id !== props.schoolId) throw new ApiError('forbidden');
    if (!record.content_kind || !communityKinds.has(record.content_kind)) {
      throw new ApiError('incompatible');
    }
    const objectId = record.submission.object_id;
    const parsedRawId = objectId.startsWith('community:')
      ? objectId.slice('community:'.length)
      : objectId;
    if (!parsedRawId) throw new ApiError('incompatible');
    return record;
  },
  {
    immediate: true,
    onDenied: () => {
      task.value = undefined;
      revokeAllImages();
    },
  },
);

const rawId = computed(() => {
  const objectId = taskQuery.data.value?.submission.object_id ?? '';
  return objectId.startsWith('community:') ? objectId.slice('community:'.length) : objectId;
});

const taskValid = computed(() => {
  const record = taskQuery.data.value;
  if (!record) return false;
  return (
    record.school_id === props.schoolId &&
    Boolean(record.content_kind && communityKinds.has(record.content_kind)) &&
    Boolean(rawId.value)
  );
});

const entryQuery = useScopedQuery<CommunityAdminEntry | null>(
  (scope) => queryKeys.community.adminEntry(scope, rawId.value),
  async (signal) => {
    try {
      const loaded = await api.adminCommunityEntry(rawId.value, signal);
      if (loaded.school_id !== props.schoolId) throw new ApiError('forbidden');
      return loaded;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) {
        return null;
      }
      throw error;
    }
  },
  {
    immediate: true,
    enabled: computed(() => Boolean(rawId.value && taskValid.value)),
    onDenied: () => {
      task.value = undefined;
      revokeAllImages();
    },
  },
);

const mutation = useMutation({ onDenied: clear });
const needsReload = computed(() => ['conflict', 'not_found'].includes(mutation.error.value));
const entry = computed(() => entryQuery.data.value ?? undefined);
const declaredImageRefs = computed(() => collectDeclaredImageRefs(entry.value));
const hasUnverifiedImages = computed(() => {
  if (!entry.value) return false;
  return declaredImageRefs.value.some((refId) => {
    const state = imageStates.value[refId];
    return !state || state.status === 'loading' || state.status === 'error';
  });
});

const panelStatus = computed(() => {
  if (taskQuery.status.value === 'error') return 'error';
  if (taskQuery.status.value === 'loading') return 'loading';
  if (taskQuery.status.value === 'idle') return 'idle';
  if (!taskValid.value) return 'error';
  if (entryQuery.status.value === 'error') return 'error';
  if (entryQuery.status.value === 'loading' || entryQuery.status.value === 'idle') return 'loading';
  return 'ready';
});

const panelError = computed(() => {
  if (taskQuery.status.value === 'error') return taskQuery.error.value;
  if (taskQuery.status.value === 'ready' && !taskValid.value) return 'incompatible';
  if (entryQuery.status.value === 'error') return entryQuery.error.value;
  return '';
});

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

const allowedActions = computed<ModerationAction[]>(() => {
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

function isActionBlocked(candidate: ModerationAction): boolean {
  return hasUnverifiedImages.value && affirmativeActions.has(candidate);
}

const actionBlocked = computed(() =>
  Boolean(action.value && isActionBlocked(action.value)),
);

const actionOptions = computed(() =>
  allowedActions.value.map((value) => ({
    value,
    label: t(`page.moderation.actions.${value}`),
    disabled: isActionBlocked(value),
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

const channelLabel = computed(() => {
  const current = entry.value;
  if (!current?.channel) return '';
  const channelText = label(`page.moderation.communityChannels.${current.channel}`, current.channel);
  if (!current.zone) return channelText;
  const zoneText = label(`page.moderation.communityZones.${current.zone}`, current.zone);
  return `${zoneText} / ${channelText}`;
});

function attendanceMethodLabel(method: string): string {
  return label(`page.moderation.boyaMethods.${method}`, method);
}

function attendanceStageLabel(stage: string): string {
  return label(`page.moderation.boyaStages.${stage}`, stage);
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
  taskQuery.clear();
  entryQuery.clear();
  task.value = undefined;
  revokeAllImages();
}

function resetForm(record: Task) {
  initialCategory.value = record.decision?.category ?? record.submission.category;
  category.value = initialCategory.value;
  action.value = undefined;
}

watch(
  () => taskQuery.data.value,
  (record) => {
    task.value = record;
    if (!record) return;
    if (!dirty.value || !canDecide.value) resetForm(record);
    if (action.value && !allowedActions.value.includes(action.value)) {
      action.value = undefined;
    }
    mutation.dismiss();
  },
  { immediate: true },
);

watch(
  () => entryQuery.data.value,
  (loadedEntry) => {
    if (loadedEntry !== undefined && !task.value && taskQuery.data.value) {
      task.value = taskQuery.data.value;
    }
    if (action.value && !allowedActions.value.includes(action.value)) {
      action.value = undefined;
    }
    void loadImages(loadedEntry ?? undefined);
  },
  { immediate: true },
);

async function load() {
  pollDenied.value = false;
  if (!task.value || taskQuery.status.value === 'error' || !taskValid.value || entryQuery.status.value !== 'error') {
    await taskQuery.reload();
  }
  if (taskValid.value && rawId.value && !entryQuery.isFetching.value) {
    await entryQuery.reload();
  } else if (!taskQuery.data.value) {
    revokeAllImages();
  }
}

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
  isPaused: () => locked.value || panelStatus.value === 'loading',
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

function shortcutAction(approve: boolean): ModerationAction | undefined {
  if (!entry.value || !canDecide.value || locked.value || needsReload.value ||
      panelStatus.value !== 'ready' || previewOpen.value) return undefined;
  switch (task.value?.submission.kind) {
    case 'review': return approve ? 'publish' : 'hide';
    case 'report': return approve ? 'dismiss' : 'hide';
    case 'appeal': return approve ? 'restore' : 'dismiss';
    default: return undefined;
  }
}

function quickApprove() {
  if (hasUnverifiedImages.value) return;
  const next = shortcutAction(true);
  if (!next || !allowedActions.value.includes(next) || isActionBlocked(next)) return;
  action.value = next;
  void decide();
}

function focusReject() {
  const next = shortcutAction(false);
  if (!next || !allowedActions.value.includes(next) || isActionBlocked(next)) return;
  action.value = next;
  document.getElementById('community-moderation-category')?.focus();
}

function togglePreviewZoom() {
  if (entry.value && panelStatus.value === 'ready') previewOpen.value = !previewOpen.value;
}

useEventListener(window, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && previewOpen.value) {
    event.preventDefault();
    previewOpen.value = false;
  }
});

defineExpose({
  quickApprove,
  focusReject,
  togglePreviewZoom,
  retryImage,
  hasUnverifiedImages,
  imageStates,
});

async function decide() {
  const current = task.value;
  const chosen = action.value;
  if (!current || !canDecide.value || locked.value || !chosen || needsReload.value) return;
  if (!allowedActions.value.includes(chosen) || isActionBlocked(chosen)) return;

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
    <LoadState :status="panelStatus" :error="panelError" @retry="load">
      <template v-if="panelStatus === 'ready' && task">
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
            {{ channelLabel }}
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
              {{ attendanceMethodLabel(att.method) }} · {{ att.stages.map(attendanceStageLabel).join(' / ') }}
            </Tag>
          </Space>

          <div v-if="entry.check_in_attachment" class="flex flex-col gap-1 text-xs" data-testid="community-attachment-check-in">
            <strong>{{ t('page.moderation.communityCheckIn') }}</strong>
            <code v-if="entry.check_in_attachment.qr_payload" class="break-all">
              {{ entry.check_in_attachment.qr_payload }}
            </code>
            <template v-if="entry.check_in_attachment.image">
              <img
                v-if="imageStates[entry.check_in_attachment.image]?.url && imageStates[entry.check_in_attachment.image]?.status !== 'error'"
                :src="imageStates[entry.check_in_attachment.image]!.url"
                :alt="t('page.moderation.communityCheckIn')"
                :data-ref-id="entry.check_in_attachment.image"
                :class="
                  imageStates[entry.check_in_attachment.image]?.status === 'ready'
                    ? 'max-h-64 max-w-full rounded border object-contain'
                    : 'sr-only'
                "
                @load="onImageLoad(entry.check_in_attachment.image!, imageStates[entry.check_in_attachment.image]!.url!)"
                @error="onImageError(entry.check_in_attachment.image!, imageStates[entry.check_in_attachment.image]!.url!)"
              />
              <div
                v-if="imageStates[entry.check_in_attachment.image]?.status === 'error'"
                class="flex items-center gap-2 rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                data-testid="community-image-error"
                :data-ref-id="entry.check_in_attachment.image"
              >
                <span>{{ t('page.moderation.communityImageError') }}</span>
                <Button
                  size="small"
                  :data-testid="`community-image-retry-${entry.check_in_attachment.image}`"
                  @click="retryImage(entry.check_in_attachment.image!)"
                >
                  {{ t('page.moderation.communityImageRetry') }}
                </Button>
              </div>
              <div
                v-else-if="imageStates[entry.check_in_attachment.image]?.status !== 'ready'"
                class="flex items-center rounded border px-3 py-2 text-xs text-muted-foreground"
                role="status"
                aria-busy="true"
                data-testid="community-image-loading"
                :data-ref-id="entry.check_in_attachment.image"
              >
                {{ t('page.moderation.communityImageLoading') }}
              </div>
            </template>
          </div>

          <div v-if="entry.check_out_attachment" class="flex flex-col gap-1 text-xs" data-testid="community-attachment-check-out">
            <strong>{{ t('page.moderation.communityCheckOut') }}</strong>
            <code v-if="entry.check_out_attachment.qr_payload" class="break-all">
              {{ entry.check_out_attachment.qr_payload }}
            </code>
            <template v-if="entry.check_out_attachment.image">
              <img
                v-if="imageStates[entry.check_out_attachment.image]?.url && imageStates[entry.check_out_attachment.image]?.status !== 'error'"
                :src="imageStates[entry.check_out_attachment.image]!.url"
                :alt="t('page.moderation.communityCheckOut')"
                :data-ref-id="entry.check_out_attachment.image"
                :class="
                  imageStates[entry.check_out_attachment.image]?.status === 'ready'
                    ? 'max-h-64 max-w-full rounded border object-contain'
                    : 'sr-only'
                "
                @load="onImageLoad(entry.check_out_attachment.image!, imageStates[entry.check_out_attachment.image]!.url!)"
                @error="onImageError(entry.check_out_attachment.image!, imageStates[entry.check_out_attachment.image]!.url!)"
              />
              <div
                v-if="imageStates[entry.check_out_attachment.image]?.status === 'error'"
                class="flex items-center gap-2 rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                data-testid="community-image-error"
                :data-ref-id="entry.check_out_attachment.image"
              >
                <span>{{ t('page.moderation.communityImageError') }}</span>
                <Button
                  size="small"
                  :data-testid="`community-image-retry-${entry.check_out_attachment.image}`"
                  @click="retryImage(entry.check_out_attachment.image!)"
                >
                  {{ t('page.moderation.communityImageRetry') }}
                </Button>
              </div>
              <div
                v-else-if="imageStates[entry.check_out_attachment.image]?.status !== 'ready'"
                class="flex items-center rounded border px-3 py-2 text-xs text-muted-foreground"
                role="status"
                aria-busy="true"
                data-testid="community-image-loading"
                :data-ref-id="entry.check_out_attachment.image"
              >
                {{ t('page.moderation.communityImageLoading') }}
              </div>
            </template>
          </div>

          <div v-if="entry.images?.length" class="flex flex-wrap gap-2" data-testid="community-attachment-images">
            <template v-for="(refId, idx) in entry.images" :key="`${refId}-${idx}`">
              <img
                v-if="imageStates[refId]?.url && imageStates[refId]?.status !== 'error'"
                :src="imageStates[refId]!.url"
                :alt="entry.title || refId"
                :data-ref-id="refId"
                :class="
                  imageStates[refId]?.status === 'ready'
                    ? 'max-h-48 max-w-full rounded border object-contain'
                    : 'sr-only'
                "
                @load="onImageLoad(refId, imageStates[refId]!.url!)"
                @error="onImageError(refId, imageStates[refId]!.url!)"
              />
              <div
                v-if="imageStates[refId]?.status === 'error'"
                class="flex items-center gap-2 rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
                data-testid="community-image-error"
                :data-ref-id="refId"
              >
                <span>{{ t('page.moderation.communityImageError') }}</span>
                <Button
                  size="small"
                  :data-testid="`community-image-retry-${refId}`"
                  @click="retryImage(refId)"
                >
                  {{ t('page.moderation.communityImageRetry') }}
                </Button>
              </div>
              <div
                v-else-if="imageStates[refId]?.status !== 'ready'"
                class="flex items-center rounded border px-3 py-2 text-xs text-muted-foreground"
                role="status"
                aria-busy="true"
                data-testid="community-image-loading"
                :data-ref-id="refId"
              >
                {{ t('page.moderation.communityImageLoading') }}
              </div>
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

        <Alert
          v-if="canDecide && actionOptions.length > 0 && hasUnverifiedImages"
          type="warning"
          show-icon
          :message="t('page.moderation.communityImagesUnverified')"
          data-testid="community-images-unverified-alert"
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
            :disabled="locked || !action || needsReload || actionBlocked"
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
        <template v-for="(refId, idx) in declaredImageRefs" :key="`preview-${refId}-${idx}`">
          <img
            v-if="imageStates[refId]?.url && imageStates[refId]?.status !== 'error'"
            :src="imageStates[refId]!.url"
            :alt="entry.title || t('page.moderation.detailTitle')"
            :data-ref-id="refId"
            :class="imageStates[refId]?.status === 'ready' ? 'mb-2 max-w-full object-contain' : 'sr-only'"
            @load="onImageLoad(refId, imageStates[refId]!.url!)"
            @error="onImageError(refId, imageStates[refId]!.url!)"
          />
          <div
            v-if="imageStates[refId]?.status === 'error'"
            class="mb-2 flex items-center gap-2 rounded border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            :data-ref-id="refId"
          >
            <span>{{ t('page.moderation.communityImageError') }}</span>
            <Button size="small" @click="retryImage(refId)">
              {{ t('page.moderation.communityImageRetry') }}
            </Button>
          </div>
          <div
            v-else-if="imageStates[refId]?.status !== 'ready'"
            class="mb-2 flex items-center rounded border px-3 py-2 text-xs text-muted-foreground"
            role="status"
            aria-busy="true"
            :data-ref-id="refId"
          >
            {{ t('page.moderation.communityImageLoading') }}
          </div>
        </template>
      </div>
    </Modal>

    <MutationAlert
      :busy="mutation.busy.value"
      :error="pollDenied ? 'forbidden' : mutation.error.value"
      :uncertain="mutation.uncertain.value"
      @retry="retryOriginal"
    />
    <div v-if="needsReload">
      <Button :disabled="locked || panelStatus === 'loading'" @click="load">
        {{ t('page.common.reloadCompare') }}
      </Button>
    </div>
  </div>
</template>
