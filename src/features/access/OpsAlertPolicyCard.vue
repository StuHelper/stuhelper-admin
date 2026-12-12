<script setup lang="ts">
import NumberChange from '#/shared/ui/NumberChange.vue';
import type { OpsAlertPolicyStatus, OpsAlertPolicyWrite } from './ops-alert-policy-api';

import { computed, ref, shallowRef, watch, watchEffect, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Tag } from 'ant-design-vue';

import { useCapabilities } from '#/shared/capabilities';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { opsAlertCooldownBounds, useOpsAlertPolicyApi } from './ops-alert-policy-api';
const _instanceId = useId();

const emit = defineEmits<{
  access: [allowed: boolean];
  editState: [value: 'clean' | 'uncertain' | 'unsaved'];
}>();

const capability = 'platform.ops-alert-policy.manage';

const { t } = useI18n();
const format = useFormat();
const capabilities = useCapabilities();
const api = useOpsAlertPolicyApi();

const status = shallowRef<OpsAlertPolicyStatus>();
const cooldownDraft = ref<'' | number>('');
const denied = ref(false);
const saved = ref(false);

const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "access", "OpsAlertPolicyCard", "load", _instanceId], api.get, { onDenied: deny });
const write = useMutation({ onDenied: deny });

const enabled = computed(() => capabilities.status.value !== 'loading' && capabilities.has(capability));
const visible = computed(() => enabled.value && !denied.value);
const conflict = computed(() => write.error.value === 'conflict');
const locked = computed(() => write.busy.value || write.uncertain.value || conflict.value);

const cooldownValid = computed(() => {
  const value = cooldownDraft.value;
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= opsAlertCooldownBounds.minimum
    && value <= opsAlertCooldownBounds.maximum;
});

const dirty = computed(() => {
  const current = status.value?.policy;
  if (!current) return false;
  if (current.cooldown_seconds === undefined) return cooldownDraft.value !== '';
  return cooldownDraft.value !== current.cooldown_seconds;
});

function adopt(next: OpsAlertPolicyStatus) {
  status.value = next;
  cooldownDraft.value = next.policy.cooldown_seconds ?? '';
}

function clear() {
  load.clear();
  write.dismiss();
  status.value = undefined;
  cooldownDraft.value = '';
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

function accept(result: OpsAlertPolicyWrite | undefined) {
  if (!result || !status.value || denied.value) return;
  status.value = { ...status.value, policy: result };
  cooldownDraft.value = result.cooldown_seconds;
  saved.value = true;
}

async function submit() {
  const current = status.value?.policy;
  if (!current || !cooldownValid.value || !dirty.value || locked.value) return;
  saved.value = false;
  const body: OpsAlertPolicyWrite = {
    revision: current.revision,
    cooldown_seconds: Number(cooldownDraft.value),
  };
  accept(await write.run('platform-ops-alert-policy', body, api.put));
}

async function retry() {
  accept(await write.retry() as OpsAlertPolicyWrite | undefined);
}

function executorState(applied: number, reportedAt?: string): 'applied' | 'pending' | 'unreported' {
  if (!reportedAt) return 'unreported';
  const target = status.value?.policy.revision ?? 0;
  return applied >= target ? 'applied' : 'pending';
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
  <Card v-if="visible" :bordered="false" data-testid="ops-alert-policy">
    <template #extra>
      <Button :loading="load.status.value === 'loading'" :disabled="dirty || locked" @click="reload">
        {{ t('page.common.refresh') }}
      </Button>
    </template>
    <h2 id="ops-alert-policy-heading" class="mb-1 text-base font-semibold">
      {{ t('opsAlertPolicy.title') }}
    </h2>
    <p class="text-muted-foreground mb-4">{{ t('opsAlertPolicy.description') }}</p>
    <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
      <div v-if="status" class="grid min-w-0 max-w-2xl gap-4">
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <Tag :color="status.policy.revision > 0 ? 'blue' : 'default'">
            {{
              status.policy.revision > 0
                ? t('opsAlertPolicy.publishedRevision', { revision: format.number(status.policy.revision) })
                : t('opsAlertPolicy.unpublished')
            }}
          </Tag>
        </div>
        <form
          aria-labelledby="ops-alert-policy-heading"
          class="grid min-w-0 gap-4"
          novalidate
          @submit.prevent="submit"
        >
          <div class="grid min-w-0 content-start gap-1">
            <label for="ops-alert-cooldown">{{ t('opsAlertPolicy.cooldownSeconds') }}</label>
            <input
              id="ops-alert-cooldown"
              v-model="cooldownDraft"
              :disabled="locked"
              :min="opsAlertCooldownBounds.minimum"
              :max="opsAlertCooldownBounds.maximum"
              :placeholder="t('opsAlertPolicy.placeholder')"
              :aria-invalid="(dirty || cooldownDraft !== '') && !cooldownValid"
              aria-describedby="ops-alert-cooldown-range"
              class="min-h-[44px] w-full min-w-0 rounded-md border border-muted-foreground/70 bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive"
              dir="ltr"
              inputmode="numeric"
              step="1"
              type="number"
            />
            <div id="ops-alert-cooldown-range" class="text-muted-foreground text-sm">
              {{ t('opsAlertPolicy.range') }}
              <NumberChange v-if="cooldownValid" :before="status.policy.cooldown_seconds" :after="cooldownDraft" />
            </div>
          </div>
          <p v-if="(dirty || cooldownDraft !== '') && !cooldownValid" class="text-destructive text-sm" role="status">
            {{ t('opsAlertPolicy.invalid') }}
          </p>
          <div class="flex flex-wrap gap-2">
            <Button type="primary" html-type="submit" :disabled="!cooldownValid || !dirty || locked" :loading="write.busy.value">
              {{ t('page.common.save') }}
            </Button>
            <Button v-if="conflict" html-type="button" @click="reload">
              {{ t('opsAlertPolicy.reloadCurrent') }}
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
        <div class="grid min-w-0 gap-2 border-t pt-4">
          <h3 class="text-sm font-medium">{{ t('opsAlertPolicy.executorsTitle') }}</h3>
          <p v-if="status.executors.length === 0" class="text-muted-foreground text-sm">
            {{ t('opsAlertPolicy.noExecutors') }}
          </p>
          <ul v-else class="grid min-w-0 gap-2">
            <li
              v-for="item in status.executors"
              :key="item.executor"
              class="flex flex-wrap items-center justify-between gap-2 rounded border px-3 py-2 text-sm"
            >
              <span class="font-medium"><bdi>{{ item.executor }}</bdi></span>
              <div class="flex flex-wrap items-center gap-2">
                <Tag
                  :color="
                    executorState(item.applied_revision, item.reported_at) === 'applied'
                      ? 'green'
                      : executorState(item.applied_revision, item.reported_at) === 'pending'
                        ? 'orange'
                        : 'default'
                  "
                >
                  {{ t(`opsAlertPolicy.states.${executorState(item.applied_revision, item.reported_at)}`) }}
                </Tag>
                <span class="text-muted-foreground">
                  {{ t('opsAlertPolicy.appliedRevision', { revision: format.number(item.applied_revision) }) }}
                </span>
                <span v-if="item.reported_at" class="text-muted-foreground">
                  {{ format.dateTime(item.reported_at) }}
                </span>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </LoadState>
  </Card>
</template>
