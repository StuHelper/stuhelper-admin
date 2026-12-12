<script setup lang="ts">
import AmountDraft from '#/shared/ui/AmountDraft.vue';
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Duration } from './duration';
import type { QuotaUnit } from './quota';

import type { components } from '@stuhelper/sdk/generated/contribution';

import { computed, onMounted, ref, shallowRef, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Select, Space } from 'ant-design-vue';

import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useHttp } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { contributionSchemas } from '#/shared/api/schemas/contribution';
import { factors, durationSeconds, durationUnits, splitDuration } from './duration';
import { defaultQuotaUnit, formatQuotaPlaceholder, parseQuotaBytes } from './quota';
const _instanceId = useId();

type Policy = components['schemas']['AdminPolicy'];
type Revision = components['schemas']['PolicyRevision'];
type Update = components['schemas']['PolicyUpdate'];
type Quota = { amount: string; unit: QuotaUnit };
type Draft = {
  adapters: string[];
  exitTarget: Duration;
  maxBytes: Quota;
  maxTerm: Duration;
  minBytes: Quota;
  minTerm: Duration;
  ownerLimit?: number;
  renewalNotice: Duration;
};

const endpoint = '/api/v1/storage-contributions/admin/policy';
const parsePolicy = parseSchema<Policy>(contributionSchemas, 'AdminPolicy');
const parseRevision = parseSchema<Revision>(contributionSchemas, 'PolicyRevision');
const byteFields = ['minBytes', 'maxBytes'] as const;
const secondsKeys = {
  minTerm: 'min_term_seconds', maxTerm: 'max_term_seconds',
  exitTarget: 'exit_target_seconds', renewalNotice: 'renewal_notice_seconds',
} as const;
const termFields = ['minTerm', 'maxTerm', 'exitTarget'] as const;
const quotaOptions = ['B', 'GB', 'TB'].map(value => ({ value, label: value }));
const maxBytes = 2 ** 46;
const maxSeconds = 366 * 86_400;
const { t } = useI18n();
const format = useFormat();
const http = useHttp();
const draft = ref<Draft>();
const baseline = shallowRef<Policy>();
const saved = ref(false);
const revoked = ref(false);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "storage", "ContributionPolicyCard", "load", _instanceId], signal => http.json(endpoint, parsePolicy, { query: { include: 'renewal_notice' }, signal }), { onDenied: clear });
const write = useMutation({ onDenied: clear });
const locked = computed(() => write.busy.value || write.uncertain.value || load.status.value === 'loading');
const durationFields = computed(() => baseline.value?.current.settings.renewal_notice_seconds === undefined
  ? termFields : [...termFields, 'renewalNotice'] as const);
const termOptions = computed(() => durationUnits.map(unit => ({ label: t(`contributionPolicy.${unit}`), value: unit })));
const adapters = computed(() => baseline.value?.registered_adapters.map((value, index) => ({
  value,
  label: value === 'bhpan' ? 'BHpan' : (value === 'cos' ? t('contributionPolicy.cloudStorage') :
    t('contributionPolicy.adapterNumber', { position: format.value.number(index + 1) })),
})) ?? []);

function quota(bytes: number): Quota {
  const unit = defaultQuotaUnit(bytes);
  return { amount: formatQuotaPlaceholder(bytes, unit), unit };
}
function adopt(value: Policy) {
  const settings = value.current.settings;
  baseline.value = value;
  draft.value = {
    adapters: [...settings.adapters], minBytes: quota(settings.min_bytes), maxBytes: quota(settings.max_bytes),
    minTerm: splitDuration(settings.min_term_seconds), maxTerm: splitDuration(settings.max_term_seconds),
    exitTarget: splitDuration(settings.exit_target_seconds), renewalNotice: splitDuration(settings.renewal_notice_seconds ?? 0),
    ownerLimit: settings.max_per_owner,
  };
  revoked.value = false;
}
function clear() {
  draft.value = undefined;
  baseline.value = undefined;
  saved.value = false;
  revoked.value = true;
}
const byteValues = computed(() => {
  const value = draft.value;
  if (!value) return { minBytes: 0, maxBytes: 0 };
  return {
    minBytes: parseQuotaBytes(value.minBytes.amount, value.minBytes.unit) ?? 0,
    maxBytes: parseQuotaBytes(value.maxBytes.amount, value.maxBytes.unit) ?? 0,
  };
});
function invalidQuota(field: typeof byteFields[number]) {
  const value = byteValues.value[field];
  const { minBytes, maxBytes: upper } = byteValues.value;
  return value < 1 || value > maxBytes || (upper > 0 && minBytes > upper);
}
const payload = computed<undefined | Update>(() => {
  const details = draft.value;
  const initial = baseline.value;
  if (!details || !initial) return undefined;
  const { minBytes: min_bytes, maxBytes: max_bytes } = byteValues.value;
  const min_term_seconds = durationSeconds(details.minTerm);
  const max_term_seconds = durationSeconds(details.maxTerm);
  const exit_target_seconds = durationSeconds(details.exitTarget);
  const max_per_owner = details.ownerLimit ?? 0;
  const renewalNotice = initial.current.settings.renewal_notice_seconds === undefined
    ? undefined : durationSeconds(details.renewalNotice);
  const terms = [min_term_seconds, max_term_seconds, exit_target_seconds];
  if (renewalNotice !== undefined) terms.push(renewalNotice);
  if (min_bytes < 1 || max_bytes < min_bytes || max_bytes > maxBytes ||
    terms.some(value => !Number.isSafeInteger(value) || value < 1 || value > maxSeconds) ||
    max_term_seconds < min_term_seconds ||
    !Number.isInteger(max_per_owner) || max_per_owner < 1 || max_per_owner > initial.max_per_owner_ceiling) return undefined;
  return { expected_revision: initial.current.revision, settings: {
    adapters: [...details.adapters], min_bytes, max_bytes, min_term_seconds, max_term_seconds,
    exit_target_seconds, max_per_owner,
    ...(renewalNotice === undefined ? {} : { renewal_notice_seconds: renewalNotice }),
  } };
});
const edited = computed(() => !!draft.value && (!payload.value ||
  JSON.stringify(payload.value.settings) !== JSON.stringify(baseline.value?.current.settings)));
useLeaveGuard(() => write.uncertain.value ? t('page.common.leaveUncertain') :
  (edited.value || write.busy.value ? t('page.common.leaveUnsaved') : ''));

async function refresh() {
  if (locked.value) return;
  saved.value = false;
  await load.reload();
  if (load.data.value) {
    adopt(load.data.value);
    write.dismiss();
  }
}
function committed(revision: Revision) {
  if (baseline.value) adopt({ ...baseline.value, current: revision });
  saved.value = true;
}
async function save() {
  const body = payload.value;
  if (!body || !edited.value || locked.value || write.error.value === 'conflict') return;
  saved.value = false;
  const result = await write.run(`contribution-policy:${body.expected_revision}`, body, (value, key) =>
    http.json(endpoint, parseRevision, { method: 'PUT', body: value, key }));
  if (result) committed(result);
}
async function retry() {
  const result = await write.retry();
  if (result) committed(result as Revision);
}
onMounted(refresh);
</script>

<template>
  <Card v-if="!revoked" id="policy" :title="t('contributionPolicy.title')">
    <LoadState v-if="!draft || load.status.value === 'error'" :status="load.status.value" :error="load.error.value" @retry="refresh" />
    <Form v-if="draft" layout="vertical" @submit.prevent="save">
      <p class="mb-3 text-sm text-muted-foreground">{{ t('contributionPolicy.help') }}</p>
      <MutationAlert
class="mb-3" :busy="write.busy.value" :uncertain="write.uncertain.value"
        :error="write.error.value" :success="saved ? t('page.common.saved') : undefined" @retry="retry"
/>
      <Alert v-if="write.error.value === 'conflict'" class="mb-3" show-icon type="info" :message="t('contributionPolicy.conflict')" />
      <FormItem :label="t('contributionPolicy.adapters')" html-for="contribution-policy-adapters">
        <Select
id="contribution-policy-adapters" v-model:value="draft.adapters" mode="multiple" show-search
          option-filter-prop="label" :options="adapters" :disabled="locked"
/>
      </FormItem>
      <div class="grid gap-x-4 md:grid-cols-2">
        <FormItem v-for="field in byteFields" :key="field" :label="t(`contributionPolicy.${field}`)" :html-for="`contribution-policy-${field}`">
          <div class="amount-field">
            <AmountDraft
              :id="`contribution-policy-${field}`"
              v-model:value="draft[field].amount"
              :before="baseline && formatQuotaPlaceholder(baseline.current.settings[field === 'minBytes' ? 'min_bytes' : 'max_bytes'], draft[field].unit)"
              :invalid="invalidQuota(field)"
              inputmode="decimal"
              :disabled="locked"
            />
            <Select
v-model:value="draft[field].unit" :aria-label="t('contributionPolicy.sizeUnit')"
              :options="quotaOptions" :disabled="locked"
/>
          </div>
        </FormItem>
        <FormItem v-for="field in durationFields" :key="field" :label="t(`contributionPolicy.${field}`)" :html-for="`contribution-policy-${field}`">
          <div class="amount-field">
            <NumericDraft
              :id="`contribution-policy-${field}`"
              v-model:value="draft[field].amount"
              :before="(baseline?.current.settings[secondsKeys[field]] ?? 0) / factors[draft[field].unit]"
              :minimum="1"
              :maximum="Math.floor(maxSeconds / factors[draft[field].unit])"
              :disabled="locked"
              class="w-full"
            />
            <Select
v-model:value="draft[field].unit" :aria-label="t('contributionPolicy.timeUnit')"
              :options="termOptions" :disabled="locked"
/>
          </div>
        </FormItem>
        <FormItem :label="t('contributionPolicy.ownerLimit')" html-for="contribution-policy-owner-limit">
          <NumericDraft :before="baseline?.current.settings.max_per_owner"
id="contribution-policy-owner-limit" v-model:value="draft.ownerLimit" class="w-full"
            :minimum="1" :maximum="baseline?.max_per_owner_ceiling" :disabled="locked"
/>
        </FormItem>
      </div>
      <Alert v-if="!payload" class="mb-3" show-icon type="warning" :message="t('contributionPolicy.invalid')" />
      <Space wrap>
        <Button
type="primary" html-type="submit" :loading="write.busy.value"
          :disabled="!edited || !payload || locked || write.error.value === 'conflict'"
>
{{ t('page.common.save') }}
</Button>
        <Button :disabled="locked" @click="refresh">{{ t('contributionPolicy.reload') }}</Button>
      </Space>
    </Form>
  </Card>
</template>

<style scoped>
.amount-field {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(5.5rem, 34%, 8rem);
  gap: 0.5rem;
}

.amount-field > :deep(.ant-input),
.amount-field > :deep(.ant-input-number),
.amount-field > :deep(.ant-select) {
  width: 100%;
  min-width: 0;
}
</style>
