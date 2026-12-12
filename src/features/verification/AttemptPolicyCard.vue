<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Schemas } from './api';

import { computed, reactive, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Form, FormItem } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useVerification } from './api';
const _instanceId = useId();

const { active } = defineProps<{ active: boolean }>();
const { t } = useI18n();
const format = useFormat();
const api = useVerification();
const endpoint = '/api/v1/admin/verification/attempt-policy';
const fields = ['account_attempts_per_hour', 'account_attempts_per_day', 'ip_attempts_per_hour'] as const;
const draft = reactive<Partial<Schemas['AttemptLimits']>>({});
const current = shallowRef<Schemas['AttemptPolicy']>();
const denied = ref(false);
const saved = ref(false);
const comparing = ref(false);
const stale = ref(false);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "verification", "AttemptPolicyCard", "load", _instanceId], signal => api.get('AttemptPolicy', endpoint, signal), { onDenied: clearDenied });
const write = useMutation({ onDenied: clearDenied });
const locked = computed(() => write.busy.value || write.uncertain.value || load.status.value === 'loading');
const loadFailed = computed(() => load.status.value === 'error');
const changed = computed(() => {
  const policy = current.value;
  return !!policy && fields.some(field => draft[field] !== policy.limits[field]);
});
const valid = computed(() => {
  const policy = current.value;
  return !!policy && fields.every(field => {
    const value = draft[field];
    return value !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= policy.deployment_ceiling[field];
  });
});

useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return changed.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

function clearDenied() {
  denied.value = true;
  current.value = undefined;
  for (const field of fields) delete draft[field];
  comparing.value = false;
  stale.value = false;
  saved.value = false;
  load.clear();
}

async function refresh() {
  if (locked.value) return;
  const previous = current.value;
  const compare = stale.value || comparing.value;
  saved.value = false;
  await load.reload();
  const policy = load.data.value;
  if (!policy) return;
  for (const field of fields) {
    if (!previous || draft[field] === previous.limits[field]) draft[field] = policy.limits[field];
  }
  current.value = policy;
  denied.value = false;
  stale.value = false;
  comparing.value = !!previous && changed.value && (compare || previous.revision !== policy.revision);
  write.dismiss();
}

watch(() => active, visible => { if (visible) void refresh(); }, { immediate: true });

function handleResult(policy?: Schemas['AttemptPolicy']) {
  if (policy) {
    current.value = policy;
    Object.assign(draft, policy.limits);
    comparing.value = false;
    saved.value = true;
  } else if (write.error.value === 'conflict') {
    stale.value = true;
  }
}

async function save() {
  const policy = current.value;
  if (!policy || locked.value || loadFailed.value || stale.value || !valid.value || !changed.value) return;
  saved.value = false;
  const input: Schemas['AttemptPolicyInput'] = { revision: policy.revision, limits: draft as Schemas['AttemptLimits'] };
  handleResult(await write.run(endpoint, input, (body, key) => api.write('AttemptPolicy', endpoint, body, 'PUT', undefined, key)));
}

async function retry() {
  const receipt = (await write.retry()) as Schemas['AttemptPolicy'] | undefined;
  handleResult(receipt);
  if (!receipt) return;
  // The original receipt can predate another administrator's update.
  await refresh();
  saved.value = !denied.value;
}
</script>

<template>
  <section
    v-if="!denied && (current || load.status.value === 'error')"
    aria-labelledby="verification-attempt-policy-heading"
    class="border-border mb-5 max-w-3xl border-b pb-5"
  >
    <h2 id="verification-attempt-policy-heading" class="mb-2 text-base font-semibold">{{ t('verificationAttemptPolicy.title') }}</h2>
    <LoadState v-if="load.status.value === 'error' || !current" :status="load.status.value" :error="load.error.value" @retry="refresh" />
    <Form v-if="current" layout="vertical" @submit.prevent="save">
      <p class="text-muted-foreground mb-4 text-sm">{{ t('verificationAttemptPolicy.description') }}</p>
      <Alert v-if="comparing" class="mb-4" type="info" show-icon :message="t('page.common.compareNotice')" />
      <div class="grid gap-x-4 md:grid-cols-2">
        <FormItem
          v-for="field in fields"
          :key="field"
          :label="t(`verificationAttemptPolicy.${field}`)"
          :html-for="`verification-attempt-${field}`"
        >
          <NumericDraft :before="current.limits[field]"
            :id="`verification-attempt-${field}`"
            v-model:value="draft[field]"
            class="w-full"
            :minimum="1"
            :maximum="current.deployment_ceiling[field]"
            :disabled="locked"
          />
          <template #extra>
            <div>{{ t('verificationAttemptPolicy.deploymentCeiling', { limit: format.number(current.deployment_ceiling[field]) }) }}</div>
            <div v-if="comparing">{{ t('verificationAttemptPolicy.effectiveValue', { value: format.number(current.limits[field]) }) }}</div>
          </template>
        </FormItem>
      </div>
      <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" :success="saved ? t('page.common.saved') : ''" @retry="retry" />
      <div class="mt-3 flex flex-wrap gap-2">
        <Button type="primary" html-type="submit" :disabled="locked || loadFailed || stale || !valid || !changed">{{ t('page.common.save') }}</Button>
        <Button v-if="stale" :disabled="locked" @click="refresh">{{ t('page.common.reloadCompare') }}</Button>
      </div>
    </Form>
  </section>
</template>
