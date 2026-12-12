<script setup lang="ts">
import type { PolicyAuditEntry, PolicyHistoryEntry, PolicyLane } from './policyApi';

import { ref, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card } from 'ant-design-vue';

import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';

import { useGuardPolicyApi } from './policyApi';
const _instanceId = useId();

const { t } = useI18n();
const format = useFormat();
const api = useGuardPolicyApi();
const lane = ref<PolicyLane>('rules');
const lanes: PolicyLane[] = ['rules', 'captcha'];
const history = useScopedInfiniteQuery<PolicyHistoryEntry>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "guard", "PolicyHistory", "history", _instanceId], async (cursor, signal) => {
  const page = await api.history(lane.value, cursor, signal);
  return { items: page.items, next: page.next_before ? String(page.next_before) : '' };
}, { onDenied: () => { audit.clear(); } });
const audit = useScopedInfiniteQuery<PolicyAuditEntry>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "guard", "PolicyHistory", "audit", _instanceId], async (cursor, signal) => {
  const page = await api.audit(lane.value, cursor, signal);
  return { items: page.items, next: page.next_before ? String(page.next_before) : '' };
}, { onDenied: () => { history.clear(); } });
watch(lane, () => { void Promise.all([history.reload(), audit.reload()]); }, { immediate: true });
</script>

<template>
  <div class="grid min-w-0 gap-4">
    <label for="guard-history-lane">{{ t('page.accessGuard.history.lane') }}</label>
    <select id="guard-history-lane" v-model="lane" class="ant-input max-w-full sm:w-72">
      <option v-for="value in lanes" :key="value" :value="value">{{ t(`page.accessGuard.lane.${value}`) }}</option>
    </select>
    <Card :title="t('page.accessGuard.history.published')" class="min-w-0">
      <LoadState
        retain-rows :status="history.status.value"
        :error="history.error.value"
        :empty="history.items.value.length === 0"
        @retry="history.retry"
      >
        <ul class="grid gap-3">
          <li v-for="item in history.items.value" :key="item.revision" class="border-b pb-2">
            <div class="flex flex-wrap gap-x-2 font-medium">
              <span>{{ t('page.accessGuard.history.revision', { revision: format.number(item.revision) }) }}</span>
              <time :datetime="item.published_at">{{ format.dateTime(item.published_at) }}</time>
            </div>
          </li>
        </ul>
        <Button v-if="history.next.value" class="mt-3" :loading="history.appending.value" @click="history.loadMore">{{ t('page.common.loadMore') }}</Button>
      </LoadState>
    </Card>
    <Card :title="t('page.accessGuard.history.audit')" class="min-w-0">
      <LoadState retain-rows :status="audit.status.value" :error="audit.error.value" :empty="audit.items.value.length === 0" @retry="audit.retry">
        <ul class="grid gap-3">
          <li v-for="item in audit.items.value" :key="item.sequence" class="border-b pb-2">
            <div class="flex flex-wrap gap-x-2 font-medium">
              <span>{{ t(`page.accessGuard.history.action.${item.action}`) }}</span>
              <span>{{ t('page.accessGuard.history.revision', { revision: format.number(item.revision) }) }}</span>
              <time :datetime="item.recorded_at">{{ format.dateTime(item.recorded_at) }}</time>
            </div>
          </li>
        </ul>
        <Button v-if="audit.next.value" class="mt-3" :loading="audit.appending.value" @click="audit.loadMore">{{ t('page.common.loadMore') }}</Button>
      </LoadState>
    </Card>
  </div>
</template>
