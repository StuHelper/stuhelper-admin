<script setup lang="ts">
import NumberChange from '#/shared/ui/NumberChange.vue';
import type { TransferPolicy, TransferPolicyLimits, TransferPolicyStatus } from './transfer-policy-api';

import { computed, ref, shallowRef, watch, watchEffect, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card } from 'ant-design-vue';

import { useCapabilities } from '#/shared/capabilities';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useStorageTransferPolicyApi } from './transfer-policy-api';
const _instanceId = useId();

const emit = defineEmits<{
  access: [allowed: boolean];
  editState: [value: 'clean' | 'uncertain' | 'unsaved'];
}>();

const MiB = 1024 * 1024;
const capability = 'storage.operations.transfer-policy.manage';

const { t } = useI18n();
const format = useFormat();
const capabilities = useCapabilities();
const api = useStorageTransferPolicyApi();

const current = shallowRef<TransferPolicy>();
const limits = shallowRef<TransferPolicyLimits>();
const transfersDraft = ref<'' | number>('');
const rateMibDraft = ref<'' | number>('');
const denied = ref(false);
const saved = ref(false);

const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "storage", "TransferPolicyCard", "load", _instanceId], api.get, { onDenied: deny });
const write = useMutation({ onDenied: deny });

const enabled = computed(() => capabilities.status.value !== 'loading' && capabilities.has(capability));
const visible = computed(() => enabled.value && !denied.value);
const conflict = computed(() => write.error.value === 'conflict');
const locked = computed(() => write.busy.value || write.uncertain.value || conflict.value);

function wireBytes(value: '' | number) {
  if (value === '') return Number.NaN;
  const scaled = value * MiB;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-8 ? rounded : scaled;
}

const body = computed<TransferPolicy | undefined>(() => {
  if (!current.value) return;
  return {
    revision: current.value.revision,
    account_transfers: transfersDraft.value === '' ? Number.NaN : transfersDraft.value,
    account_bytes_per_second: wireBytes(rateMibDraft.value),
  };
});

const transfersValid = computed(() => {
  const value = body.value?.account_transfers;
  const max = limits.value?.account_transfers;
  return value !== undefined && max !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= max;
});

const minimumBytesPerSecond = computed(() => {
  if (!limits.value) return;
  const slots = transfersValid.value && body.value ? body.value.account_transfers : (current.value?.account_transfers ?? 1);
  return limits.value.minimum_bytes_per_second_per_slot * slots;
});

const rateValid = computed(() => {
  const value = body.value?.account_bytes_per_second;
  const max = limits.value?.account_bytes_per_second;
  const min = minimumBytesPerSecond.value;
  return value !== undefined && max !== undefined && min !== undefined
    && Number.isSafeInteger(value) && value >= min && value <= max;
});

const valid = computed(() => transfersValid.value && rateValid.value);
const dirty = computed(() => {
  if (!current.value || !body.value) return false;
  return body.value.account_transfers !== current.value.account_transfers
    || body.value.account_bytes_per_second !== current.value.account_bytes_per_second;
});

function adopt(status: TransferPolicyStatus) {
  current.value = status.policy;
  limits.value = status.limits;
  transfersDraft.value = status.policy.account_transfers;
  rateMibDraft.value = status.policy.account_bytes_per_second / MiB;
}

function clear() {
  load.clear();
  write.dismiss();
  current.value = undefined;
  limits.value = undefined;
  transfersDraft.value = '';
  rateMibDraft.value = '';
  saved.value = false;
}

function deny() {
  denied.value = true;
  clear();
  emit('access', false);
}

async function reload() {
  if (!enabled.value || write.busy.value || write.uncertain.value) return;
  denied.value = false;
  saved.value = false;
  write.dismiss();
  await load.reload();
  const result = load.data.value;
  if (!result) {
    if (load.error.value === 'not_found') deny();
    return;
  }
  adopt(result);
  emit('access', true);
}

function accept(result: TransferPolicyStatus | undefined) {
  if (!result || denied.value) return;
  adopt(result);
  saved.value = true;
}

async function submit() {
  if (!body.value || !valid.value || !dirty.value || locked.value) return;
  saved.value = false;
  accept(await write.run('storage-transfer-policy', body.value, api.put));
}

async function retry() {
  accept(await write.retry() as TransferPolicyStatus | undefined);
}

watch(enabled, (isEnabled) => {
  if (isEnabled) void reload();
  else {
    clear();
    emit('access', false);
  }
}, { immediate: true });

watchEffect(() => {
  if (!visible.value) {
    emit('editState', 'clean');
  } else if (write.uncertain.value) {
    emit('editState', 'uncertain');
  } else {
    emit('editState', dirty.value || write.busy.value ? 'unsaved' : 'clean');
  }
});
</script>

<template>
  <Card v-if="visible" :bordered="false" data-testid="storage-transfer-policy">
    <h2 id="storage-transfer-policy-heading" class="mb-1 text-base font-semibold">
      {{ t('storageTransferPolicy.title') }}
    </h2>
    <p class="text-muted-foreground mb-4">{{ t('storageTransferPolicy.description') }}</p>
    <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
      <form
        v-if="current && limits"
        aria-labelledby="storage-transfer-policy-heading"
        class="grid min-w-0 max-w-2xl gap-4"
        novalidate
        @submit.prevent="submit"
      >
        <div class="grid min-w-0 gap-4 sm:grid-cols-2">
          <div class="grid min-w-0 content-start gap-1">
            <label for="storage-transfer-slots">{{ t('storageTransferPolicy.accountTransfers') }}</label>
            <input
              id="storage-transfer-slots"
              v-model="transfersDraft"
              :disabled="locked"
              :max="limits.account_transfers"
              :min="1"
              :aria-invalid="!transfersValid"
              aria-describedby="storage-transfer-slots-limit"
              class="min-h-[44px] w-full min-w-0 rounded-md border border-muted-foreground/70 bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive"
              dir="ltr"
              inputmode="numeric"
              step="1"
              type="number"
            />
            <div id="storage-transfer-slots-limit" class="text-muted-foreground text-sm">
              <NumberChange v-if="transfersValid" :before="current?.account_transfers" :after="transfersDraft" />
              {{ t('storageTransferPolicy.transfersCeiling', { value: format.number(limits.account_transfers) }) }}
            </div>
          </div>
          <div class="grid min-w-0 content-start gap-1">
            <label for="storage-transfer-rate">{{ t('storageTransferPolicy.accountRate') }}</label>
            <input
              id="storage-transfer-rate"
              v-model="rateMibDraft"
              :disabled="locked"
              :max="limits.account_bytes_per_second / MiB"
              :min="(minimumBytesPerSecond ?? 1) / MiB"
              :aria-invalid="!rateValid"
              aria-describedby="storage-transfer-rate-limit"
              class="min-h-[44px] w-full min-w-0 rounded-md border border-muted-foreground/70 bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive"
              dir="ltr"
              inputmode="decimal"
              step="any"
              type="number"
            />
            <div id="storage-transfer-rate-limit" class="text-muted-foreground text-sm">
              <NumberChange v-if="rateValid" :before="current && current.account_bytes_per_second / MiB" :after="rateMibDraft" />
              {{
                t('storageTransferPolicy.rateRange', {
                  min: format.number((minimumBytesPerSecond ?? 1) / MiB, { maximumFractionDigits: 6 }),
                  max: format.number(limits.account_bytes_per_second / MiB, { maximumFractionDigits: 6 }),
                })
              }}
            </div>
          </div>
        </div>
        <p v-if="!valid" class="text-destructive text-sm" role="status">
          {{ t('storageTransferPolicy.invalid') }}
        </p>
        <div class="flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="!valid || !dirty || locked" :loading="write.busy.value">
            {{ t('page.common.save') }}
          </Button>
          <Button v-if="conflict" html-type="button" @click="reload">
            {{ t('storageTransferPolicy.reloadCurrent') }}
          </Button>
        </div>
        <MutationAlert
          :busy="write.busy.value"
          :error="write.error.value"
          :success="saved && !dirty ? t('page.common.saved') : ''"
          :uncertain="write.uncertain.value"
          @retry="retry"
        />
      </form>
    </LoadState>
  </Card>
</template>
