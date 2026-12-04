<script setup lang="ts">
import type { QuotaUnit } from './quota';

import type { components } from '#/api/contribution.gen';

import { computed, onMounted, ref, shallowRef } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, Form, FormItem, Input, InputNumber, Select, Space } from 'ant-design-vue';

import { schemaOf } from '#/shared/api/schema';
import { useAsync, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useHttp } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import contract from '../../../../../contracts/contribution.openapi.json';
import { defaultQuotaUnit, formatQuotaPlaceholder, parseQuotaBytes } from './quota';

type Policy = components['schemas']['AdminPolicy'];
type Revision = components['schemas']['PolicyRevision'];
type Update = components['schemas']['PolicyUpdate'];
type TermUnit = 'days' | 'hours' | 'minutes' | 'seconds';
type Quota = { amount: string; unit: QuotaUnit };
type Duration = { amount?: number; unit: TermUnit };
type Draft = {
  adapters: string[];
  exitTarget: Duration;
  maxBytes: Quota;
  maxTerm: Duration;
  minBytes: Quota;
  minTerm: Duration;
  renewalNotice: Duration;
  ownerLimit?: number;
};

const endpoint = '/api/v1/storage-contributions/admin/policy';
const parsePolicy = schemaOf<Policy>(contract.components.schemas, 'AdminPolicy');
const parseRevision = schemaOf<Revision>(contract.components.schemas, 'PolicyRevision');
const byteFields = ['minBytes', 'maxBytes'] as const;
const termFields = ['minTerm', 'maxTerm', 'exitTarget'] as const;
const factors: Record<TermUnit, number> = { days: 86_400, hours: 3600, minutes: 60, seconds: 1 };
const units: TermUnit[] = ['days', 'hours', 'minutes', 'seconds'];
const quotaOptions = ['B', 'GB', 'TB'].map(value => ({ value, label: value }));
const maxBytes = 2 ** 46;
const maxSeconds = 366 * factors.days;
const { t } = useI18n();
const format = useFormat();
const http = useHttp();
const draft = ref<Draft>();
const baseline = shallowRef<Policy>();
const saved = ref(false);
const revoked = ref(false);
const load = useAsync(signal => http.json(endpoint, parsePolicy, { query: { include: 'renewal_notice' }, signal }), { onDenied: clear });
const write = useMutation({ onDenied: clear });
const locked = computed(() => write.busy.value || write.uncertain.value || load.status.value === 'loading');
const durationFields = computed(() => baseline.value?.current.settings.renewal_notice_seconds === undefined
  ? termFields : [...termFields, 'renewalNotice'] as const);
const termOptions = computed(() => units.map(unit => ({ label: t(`contributionPolicy.${unit}`), value: unit })));
const adapters = computed(() => baseline.value?.registered_adapters.map((value, index) => ({
  value,
  label: value === 'bhpan' ? 'BHpan' : (value === 'cos' ? t('contributionPolicy.cloudStorage') :
    t('contributionPolicy.adapterNumber', { position: format.value.number(index + 1) })),
})) ?? []);

function quota(bytes: number): Quota {
  const unit = defaultQuotaUnit(bytes);
  return { amount: formatQuotaPlaceholder(bytes, unit), unit };
}
function duration(seconds: number): Duration {
  const unit = units.find(unit => seconds % factors[unit] === 0) ?? 'seconds';
  return { amount: seconds / factors[unit], unit };
}
function seconds(value: Duration) {
  return typeof value.amount === 'number' ? value.amount * factors[value.unit] : 0;
}
function adopt(value: Policy) {
  const settings = value.current.settings;
  baseline.value = value;
  draft.value = {
    adapters: [...settings.adapters], minBytes: quota(settings.min_bytes), maxBytes: quota(settings.max_bytes),
    minTerm: duration(settings.min_term_seconds), maxTerm: duration(settings.max_term_seconds),
    exitTarget: duration(settings.exit_target_seconds), renewalNotice: duration(settings.renewal_notice_seconds ?? 0),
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
const payload = computed<undefined | Update>(() => {
  const details = draft.value;
  const initial = baseline.value;
  if (!details || !initial) return undefined;
  const min_bytes = parseQuotaBytes(details.minBytes.amount, details.minBytes.unit) ?? 0;
  const max_bytes = parseQuotaBytes(details.maxBytes.amount, details.maxBytes.unit) ?? 0;
  const min_term_seconds = seconds(details.minTerm);
  const max_term_seconds = seconds(details.maxTerm);
  const exit_target_seconds = seconds(details.exitTarget);
  const max_per_owner = details.ownerLimit ?? 0;
  const renewalNotice = initial.current.settings.renewal_notice_seconds === undefined
    ? undefined : seconds(details.renewalNotice);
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
            <Input :id="`contribution-policy-${field}`" v-model:value="draft[field].amount" inputmode="decimal" :disabled="locked" />
            <Select
v-model:value="draft[field].unit" :aria-label="t('contributionPolicy.sizeUnit')"
              :options="quotaOptions" :disabled="locked"
/>
          </div>
        </FormItem>
        <FormItem v-for="field in durationFields" :key="field" :label="t(`contributionPolicy.${field}`)" :html-for="`contribution-policy-${field}`">
          <div class="amount-field">
            <InputNumber
:id="`contribution-policy-${field}`" v-model:value="draft[field].amount"
              :min="1" :precision="0" :disabled="locked"
/>
            <Select
v-model:value="draft[field].unit" :aria-label="t('contributionPolicy.timeUnit')"
              :options="termOptions" :disabled="locked"
/>
          </div>
        </FormItem>
        <FormItem :label="t('contributionPolicy.ownerLimit')" html-for="contribution-policy-owner-limit">
          <InputNumber
id="contribution-policy-owner-limit" v-model:value="draft.ownerLimit" class="w-full"
            :min="1" :max="baseline?.max_per_owner_ceiling" :precision="0" :disabled="locked"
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
