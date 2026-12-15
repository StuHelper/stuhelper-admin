<script setup lang="ts">
import type { AvatarDecision, PendingAvatar } from './api';

import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Form, FormItem, List, ListItem, Modal, Select } from 'ant-design-vue';

import { useScopedQuery, useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useAvatarReview } from './api';

const props = defineProps<{ active: boolean }>();
const emit = defineEmits<{ denied: [] }>();
const { t } = useI18n();
const dates = useFormat();
const api = useAvatarReview();
const taskParam = useOptionalRouteQuery('task', '');
const selected = shallowRef<PendingAvatar>();
const reason = ref<Extract<AvatarDecision, { approved: false }>['reason']>();
const url = ref('');
const decoded = ref(false);
const unreadable = ref(false);
const success = ref('');
const onDenied = () => {
  rows.clear();
  selected.value = undefined;
  taskParam.value = '';
  emit('denied');
};

const rows = useScopedInfiniteQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "avatar-review", "AvatarReviewQueue", "rows"], api.list, { onDenied });
const image = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "avatar-review", "AvatarReviewQueue", "image"], async (signal) => {
  const candidate = selected.value;
  return candidate ? api.preview(candidate, signal) : null;
}, { onDenied });
const mutation = useMutation({ onDenied });
const locked = computed(() => mutation.busy.value || mutation.uncertain.value);
const reasons = computed(() => (['copyright_violation', 'unreadable_content', 'policy_violation'] as const)
  .map((value) => ({ value, label: t(`page.avatarReview.reasons.${value}`) })));

watch(
  () => image.data.value,
  (data) => {
    if (url.value) URL.revokeObjectURL(url.value);
    url.value = data ? URL.createObjectURL(data) : '';
    decoded.value = false;
    unreadable.value = false;
  },
  { flush: 'sync' },
);
onScopeDispose(() => {
  if (url.value) URL.revokeObjectURL(url.value);
});

watch(selected, (candidate) => {
  image.clear();
  reason.value = undefined;
  mutation.dismiss();
  if (candidate) void image.reload();
}, { flush: 'sync' });

watch(() => props.active, (active) => {
  if (active) void rows.reload();
  else if (!locked.value) selected.value = undefined;
}, { immediate: true });

useLeaveGuard(() => {
  if (mutation.uncertain.value) return t('page.common.leaveUncertain');
  return mutation.busy.value ? t('page.common.leaveUnsaved') : '';
});

watch([() => props.active, rows.items, taskParam], ([active, items, taskId]) => {
  if (!active || !taskId || selected.value?.id === taskId) return;
  const match = items.find((item) => item.id === taskId);
  if (match) selected.value = match;
}, { immediate: true });

function open(candidate: PendingAvatar) {
  if (locked.value) return;
  success.value = '';
  selected.value = candidate;
  taskParam.value = candidate.id;
}

function close() {
  if (!locked.value) {
    selected.value = undefined;
    taskParam.value = '';
  }
}

let lastAction: AvatarDecision;

async function finished(result: unknown) {
  if (result === undefined) return;
  success.value = t(lastAction.approved ? 'page.avatarReview.approved' : 'page.avatarReview.rejected');
  selected.value = undefined;
  taskParam.value = '';
  await rows.reload();
}

async function decide(choice: AvatarDecision) {
  const candidate = selected.value;
  if (!candidate || locked.value || image.status.value !== 'ready' || (choice.approved && !decoded.value)) return;
  lastAction = choice;
  await finished(await mutation.run(candidate.id, choice, (input, key) => api.decide(candidate.id, input, key)));
}

async function retry() {
  await finished(await mutation.retry());
}
</script>

<template>
  <Card :bordered="false" data-testid="avatar-review-queue">
    <MutationAlert v-if="success" :busy="false" error="" :success="success" :uncertain="false" />
    <LoadState
      retain-rows :status="rows.status.value"
      :error="rows.error.value"
      :empty="rows.items.value.length === 0"
      :empty-text="t('page.avatarReview.empty')"
      @retry="rows.retry"
    >
      <List :data-source="rows.items.value" size="small">
        <template #renderItem="{ item }">
          <ListItem>
            <span>{{ t('page.avatarReview.receivedAt') }} · {{ dates.dateTime(item.created_at) }}</span>
            <template #actions>
              <Button size="small" :disabled="locked" @click="open(item)">
                {{ t('page.avatarReview.inspect') }}
              </Button>
            </template>
          </ListItem>
        </template>
      </List>
    </LoadState>
    <Button
      v-if="rows.next.value"
      :loading="rows.appending.value"
      :disabled="locked"
      @click="rows.loadMore"
    >
      {{ t('page.common.loadMore') }}
    </Button>
    <Modal
      :open="active && !!selected"
      :title="t('page.avatarReview.preview')"
      width="min(440px, 100vw)"
      :mask-closable="!locked"
      :footer="null"
      :closable="!locked"
      :keyboard="!locked"
      @cancel="close"
    >
      <LoadState
        :status="image.status.value"
        :error="image.error.value"
        @retry="image.reload"
      >
        <img
          v-if="url && !unreadable"
          :src="url"
          :alt="t('page.avatarReview.preview')"
          class="mx-auto max-h-56 max-w-full rounded-lg object-contain"
          @load="decoded = true"
          @error="unreadable = true"
        />
        <p v-else-if="unreadable" role="alert">{{ t('page.avatarReview.imageUnreadable') }}</p>
      </LoadState>
      <Form layout="vertical" class="mt-4" @submit.prevent>
        <FormItem :label="t('page.avatarReview.reason')" html-for="avatar-review-reason">
          <Select
            id="avatar-review-reason"
            v-model:value="reason"
            :options="reasons"
            :virtual="false"
            :disabled="image.status.value !== 'ready' || locked"
          />
        </FormItem>
      </Form>
      <MutationAlert
        :busy="mutation.busy.value"
        :error="mutation.error.value"
        :uncertain="mutation.uncertain.value"
        @retry="retry"
      />
      <div class="mt-4 flex flex-wrap gap-2">
        <Button type="primary" :disabled="!decoded || locked" @click="decide({ approved: true })">
          {{ t('page.avatarReview.approve') }}
        </Button>
        <Button danger :disabled="!reason || image.status.value !== 'ready' || locked" @click="reason && decide({ approved: false, reason })">
          {{ t('page.avatarReview.reject') }}
        </Button>
      </div>
    </Modal>
  </Card>
</template>
