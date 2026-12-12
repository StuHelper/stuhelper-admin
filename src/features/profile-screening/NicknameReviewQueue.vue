<script setup lang="ts">
import type { NicknameDecision, NicknameReview } from './api';

import { computed, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, List, ListItem, Space } from 'ant-design-vue';

import { useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useProfileScreening } from './api';

const props = defineProps<{ active: boolean }>();
const emit = defineEmits<{ denied: [] }>();
const { t } = useI18n();
const format = useFormat();
const api = useProfileScreening();
const rows = useScopedInfiniteQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "profile-screening", "NicknameReviewQueue", "rows"], api.list, { onDenied });
const mutation = useMutation({ onDenied });
const message = ref('');
const stale = ref(false);
const locked = computed(() => mutation.busy.value || mutation.uncertain.value);

function onDenied() {
  rows.clear();
  emit('denied');
}

watch(() => props.active, (active) => {
  if (active) void rows.reload();
}, { immediate: true });

useLeaveGuard(() => {
  if (mutation.uncertain.value) return t('page.common.leaveUncertain');
  return mutation.busy.value ? t('page.common.leaveUnsaved') : '';
});

let lastDecision: NicknameDecision;

async function afterDecision(result: unknown) {
  if (result !== undefined) {
    message.value = t(lastDecision === 'approve' ? 'page.nicknameReview.approved' : 'page.nicknameReview.rejected');
    await rows.reload();
  } else if (mutation.error.value === 'conflict') {
    stale.value = true;
    mutation.dismiss();
    await rows.reload();
  }
}

async function decide(candidate: NicknameReview, decision: NicknameDecision) {
  if (locked.value) return;
  lastDecision = decision;
  message.value = '';
  stale.value = false;
  await afterDecision(await mutation.run(candidate.id, decision, (input, key) => api.decide(candidate.id, input, key)));
}

async function retry() {
  await afterDecision(await mutation.retry());
}
</script>

<template>
  <Card :bordered="false" data-testid="nickname-review-queue">
    <Alert v-if="stale" type="warning" show-icon class="mb-3" :message="t('page.nicknameReview.stale')" />
    <MutationAlert
      class="mb-3"
      :busy="mutation.busy.value"
      :error="mutation.error.value"
      :success="message"
      :uncertain="mutation.uncertain.value"
      @retry="retry"
    />
    <LoadState
      retain-rows :status="rows.status.value === 'idle' ? 'loading' : rows.status.value"
      :error="rows.error.value"
      :empty="rows.items.value.length === 0"
      :empty-text="t('page.nicknameReview.empty')"
      @retry="rows.retry"
    >
      <List :data-source="rows.items.value" size="small">
        <template #renderItem="{ item }">
          <ListItem>
            <div class="min-w-0">
              <div class="break-all"><bdi>{{ item.nickname }}</bdi></div>
              <div class="text-muted-foreground text-xs">{{ format.dateTime(item.submitted_at) }}</div>
            </div>
            <template #actions>
              <Space wrap>
                <Button size="small" :disabled="locked" @click="decide(item, 'approve')">
                  {{ t('page.nicknameReview.approve') }}
                </Button>
                <Button danger size="small" :disabled="locked" @click="decide(item, 'reject')">
                  {{ t('page.nicknameReview.reject') }}
                </Button>
              </Space>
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
  </Card>
</template>
