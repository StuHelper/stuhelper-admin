<script setup lang="ts">
import type { RewardObjectCandidate, RewardObjectType } from './api';

import { computed, onScopeDispose, ref, shallowRef, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Select } from 'ant-design-vue';

import { ApiError, errorCode } from '#/shared/api/errors';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';

import { useBillingAdmin } from './api';
const _instanceId = useId();

const props = defineProps<{
  disabled: boolean;
  kind: RewardObjectType;
  rule: string;
}>();
const emit = defineEmits<{ denied: [code: string] }>();
const model = defineModel<string>();
const { t } = useI18n();
const format = useFormat();
const api = useBillingAdmin();
const query = ref('');
const selected = shallowRef<RewardObjectCandidate>();
let timer: ReturnType<typeof setTimeout> | undefined;

const matches = useScopedInfiniteQuery<RewardObjectCandidate>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "billing", "RewardObjectSelect", "matches", _instanceId], async (after, signal) => {
  const results = await api.rewardObjects(props.rule, query.value, after, signal);
  if (results.object_type !== props.kind) throw new ApiError('billing_conflict', false, 409);
  return results;
}, { onDenied: error => emit('denied', errorCode(error)) });

const options = computed(() => {
  const items = [...matches.items.value];
  if (selected.value && model.value && !items.some(item => item.id === model.value)) items.push(selected.value);
  return items.map(item => ({
    value: item.id,
    label: item.at ? `${item.title} · ${format.value.dateTime(item.at)}` : item.title,
  }));
});

function clear() {
  selected.value = undefined;
  model.value = undefined;
}

function search(value: string) {
  const next = value.trim();
  if (query.value === next) return;
  query.value = next;
  clear();
  matches.clear();
  clearTimeout(timer);
  timer = setTimeout(() => { void matches.reload(); }, 220);
}

function select(value: unknown) {
  selected.value = matches.items.value.find(item => item.id === value);
  model.value = selected.value?.id;
}

function open(visible: boolean) {
  if (visible && matches.status.value === 'idle') void matches.reload();
}

onScopeDispose(() => clearTimeout(timer));
</script>

<template>
  <Select
    id="billing-grant-object"
    :aria-label="t('page.billing.accounts.object')"
    :disabled="disabled"
    :filter-option="false"
    :loading="matches.status.value === 'loading'"
    :options="options"
    :placeholder="t('billingReward.search')"
    :value="model"
    :virtual="false"
    allow-clear
    class="w-full"
    show-search
    @clear="clear"
    @dropdown-visible-change="open"
    @search="search"
    @select="select"
  />
  <LoadState v-if="matches.error.value" :status="matches.status.value" :error="matches.error.value" @retry="matches.reload" />
  <Button v-if="matches.next.value" :disabled="disabled" :loading="matches.appending.value" @click="matches.loadMore">
    {{ t('page.common.loadMore') }}
  </Button>
</template>
