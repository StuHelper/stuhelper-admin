<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Schemas } from './api';

import { computed, onBeforeUnmount, reactive, ref, shallowRef, useId, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Form, FormItem, Switch, Tag } from 'ant-design-vue';

import { errorCode } from '#/shared/api/errors';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useVerification } from './api';
const _instanceId = useId();

type Policy = Schemas['FaceIDPolicy'] | Schemas['MarketPolicy'];

const { active, school = '' } = defineProps<{ active: boolean; school?: string }>();
const emit = defineEmits<{ lockedChange: [locked: boolean] }>();
const { t } = useI18n();
const format = useFormat();
const id = useId();
const api = useVerification();
const endpoint = school
  ? `/api/v1/admin/verification/schools/${encodeURIComponent(school)}/faceid-policy`
  : '/api/v1/admin/verification/market-policy';
const fields = ['attempts_per_hour', 'attempts_per_day'] as const;
const current = shallowRef<Policy>();
const draftPaused = ref(false);
const draftLimits = reactive<Partial<Schemas['FaceIDLimits']>>({});
const stale = ref(false);
const comparing = ref(false);
const saved = ref(false);
const market = computed(() => current.value && 'paused' in current.value ? current.value : undefined);
const faceID = computed(() => current.value && 'limits' in current.value ? current.value : undefined);
const changed = computed(() => market.value
  ? draftPaused.value !== market.value.paused
  : !!faceID.value && fields.some(field => draftLimits[field] !== faceID.value?.limits[field]));
defineExpose({ changed });
const valid = computed(() => !!market.value || !!faceID.value && fields.every(field => {
  const value = draftLimits[field];
  const ceiling = faceID.value?.deployment_ceiling[field];
  return value !== undefined && ceiling !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= ceiling;
}));

const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "verification", "ExternalIdentityPolicyCard", "load", _instanceId], async (signal) => {
  try {
    return school ? await api.get('FaceIDPolicy', endpoint, signal) : await api.get('MarketPolicy', endpoint, signal);
  } catch (error) {
    if (errorCode(error) === 'not_found') return null;
    throw error;
  }
}, { onDenied: clear });
const write = useMutation({ onDenied: clear });
const writing = computed(() => write.busy.value || write.uncertain.value);
const locked = computed(() => writing.value || load.status.value === 'loading');

watch(writing, value => emit('lockedChange', value));
onBeforeUnmount(() => emit('lockedChange', false));
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return changed.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

function clear() {
  load.clear();
  current.value = undefined;
  draftPaused.value = false;
  for (const field of fields) delete draftLimits[field];
  stale.value = false;
  comparing.value = false;
  saved.value = false;
}

async function refresh() {
  if (!active || locked.value) return;
  const previous = current.value;
  saved.value = false;
  await load.reload();
  const latest = load.data.value;
  if (latest === null) clear();
  if (!latest) return;
  if ('paused' in latest) {
    if (!previous || !('paused' in previous) || draftPaused.value === previous.paused) draftPaused.value = latest.paused;
  } else {
    for (const field of fields) {
      if (!previous || !('limits' in previous) || draftLimits[field] === previous.limits[field]) draftLimits[field] = latest.limits[field];
    }
  }
  current.value = latest;
  comparing.value = changed.value && (!!previous && previous.revision !== latest.revision || comparing.value || stale.value);
  stale.value = false;
  write.dismiss();
}

watch(() => active, visible => { if (visible) void refresh(); }, { immediate: true });

function apply(receipt?: Policy) {
  if (receipt) {
    current.value = receipt;
    if ('paused' in receipt) draftPaused.value = receipt.paused;
    else Object.assign(draftLimits, receipt.limits);
    stale.value = false;
    comparing.value = false;
    saved.value = true;
  } else if (write.error.value === 'not_found') {
    clear();
  } else if (write.error.value === 'conflict') {
    stale.value = true;
  }
}

async function save() {
  const policy = current.value;
  if (!policy || locked.value || load.status.value === 'error' || stale.value || !valid.value || !changed.value) return;
  saved.value = false;
  if ('paused' in policy) {
    const input: Schemas['MarketPolicyInput'] = { revision: policy.revision, paused: draftPaused.value };
    apply(await write.run(endpoint, input, (body, key) => api.write('MarketPolicy', endpoint, body, 'PUT', undefined, key)));
  } else {
    const input: Schemas['FaceIDPolicyInput'] = { revision: policy.revision, limits: draftLimits as Schemas['FaceIDLimits'] };
    apply(await write.run(endpoint, input, (body, key) => api.write('FaceIDPolicy', endpoint, body, 'PUT', undefined, key)));
  }
}

async function retry() {
  const receipt = (await write.retry()) as Policy | undefined;
  apply(receipt);
  if (receipt) {
    await refresh();
    saved.value = !!current.value;
  }
}
</script>

<template>
  <section v-if="current || load.status.value === 'error'" :aria-labelledby="`${id}-title`" class="border-border mb-5 max-w-3xl border-b pb-5">
    <h2 :id="`${id}-title`" class="mb-2 text-base font-semibold">
      {{ t(school ? 'verificationExternalIdentity.faceID' : 'verificationExternalIdentity.market') }}
    </h2>
    <LoadState v-if="load.status.value === 'error' || !current" :status="load.status.value" :error="load.error.value" @retry="refresh" />
    <Form v-if="current" layout="vertical" @submit.prevent="save">
      <Alert v-if="comparing" class="mb-4" type="info" show-icon :message="t('page.common.compareNotice')" />
      <template v-if="market">
        <p class="text-muted-foreground mb-4 text-sm">{{ t('verificationExternalIdentity.marketDescription') }}</p>
        <FormItem :label="t('verificationExternalIdentity.pause')" :html-for="`${id}-pause`">
          <div class="flex flex-wrap items-center gap-3">
            <Switch :id="`${id}-pause`" v-model:checked="draftPaused" :aria-label="t('verificationExternalIdentity.pause')" :disabled="locked" />
            <Tag>
              {{ t(market.paused ? 'verificationExternalIdentity.paused' : market.available ? 'verificationExternalIdentity.accepting' : 'verificationExternalIdentity.unavailable') }}
            </Tag>
          </div>
        </FormItem>
      </template>
      <template v-if="faceID">
        <p class="text-muted-foreground mb-4 text-sm">{{ t('verificationExternalIdentity.faceIDDescription') }}</p>
        <div class="grid gap-x-4 md:grid-cols-2">
          <FormItem v-for="field in fields" :key="field" :label="t(`verificationExternalIdentity.${field}`)" :html-for="`${id}-${field}`">
            <NumericDraft :before="faceID.limits[field]" :id="`${id}-${field}`" v-model:value="draftLimits[field]" class="w-full" :minimum="1" :maximum="faceID.deployment_ceiling[field]" :disabled="locked" />
            <template #extra>
              <div>{{ t('verificationAttemptPolicy.deploymentCeiling', { limit: format.number(faceID.deployment_ceiling[field]) }) }}</div>
              <div v-if="comparing">{{ t('verificationAttemptPolicy.effectiveValue', { value: format.number(faceID.limits[field]) }) }}</div>
            </template>
          </FormItem>
        </div>
      </template>
      <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" :success="saved ? t('page.common.saved') : ''" @retry="retry" />
      <div class="mt-3 flex flex-wrap gap-2 rtl:justify-end md:rtl:justify-start">
        <Button type="primary" html-type="submit" :disabled="locked || load.status.value === 'error' || stale || !valid || !changed">{{ t('page.common.save') }}</Button>
        <Button v-if="stale" :disabled="locked" @click="refresh">{{ t('page.common.reloadCompare') }}</Button>
      </div>
    </Form>
  </section>
</template>
