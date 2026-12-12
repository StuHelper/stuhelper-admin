<script setup lang="ts">
import AmountDraft from '#/shared/ui/AmountDraft.vue';
import type { DeepReadonly } from 'vue';

import type { InstanceHealth, JobFailure } from './api';
import type { QuotaUnit } from './quota';

import { computed, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Modal, Select, Space, Statistic, Table, TabPane, Tabs, Tag } from 'ant-design-vue';

import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';
import { stateColor } from '#/shared/ui/state-color';

import { defaultQuotaUnit, formatQuotaPlaceholder, parseQuotaBytes } from './quota';
import TransferPolicyCard from './TransferPolicyCard.vue';
import { useStorage } from './useStorage';

/**
 * Storage operations: instance capacity and commands, objects missing
 * replicas, and blocked background jobs. A command with an unknown outcome can
 * only be retried with the original request.
 */
const instanceTitle = (item: DeepReadonly<InstanceHealth>) => item.adapter === 'cos' ? 'COS' :
  `${item.adapter === 'bhpan' ? 'BHpan' : item.adapter ?? t('page.storage.instances')} · ${item.account_hint || t('page.storage.trust.noHint')}`;
const quotaUnits: QuotaUnit[] = ['GB', 'TB', 'B'];

const { t, te } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const { data, loading, sending, error, pending, uncertain, completed, reload, prepareInstance, prepareJob, saveFallbackAlert, cancel, submit, nextObjects, nextFailures, firstPage } = useStorage();
const limits = ref<Record<string, string>>({});
const units = ref<Record<string, QuotaUnit>>({});
const alerts = ref<Record<string, string>>({});
const tab = useEnumRouteQuery('tab', ['instances', 'objects', 'failures'] as const, 'instances');
const hadOperationsAccess = ref(false);
const transferPolicyAllowed = ref(false);
const transferPolicyEdits = ref<'clean' | 'uncertain' | 'unsaved'>('clean');
const locked = computed(() => loading.value || sending.value || pending.value !== null);
const showOperationsError = computed(() =>
  !!error.value && !pending.value && (hadOperationsAccess.value || !transferPolicyAllowed.value || error.value !== 'forbidden'),
);
watch(data, (current) => {
  if (current) hadOperationsAccess.value = true;
}, { immediate: true });
useLeaveGuard(() => {
  if (uncertain.value || transferPolicyEdits.value === 'uncertain') return t('page.common.leaveUncertain');
  return sending.value || pending.value !== null || transferPolicyEdits.value === 'unsaved' ? t('page.common.leaveUnsaved') : '';
});
const label = (key: string) => (te(key) ? t(key) : t('page.storage.unknown'));
const confirmation = computed(() => (pending.value ? t('page.storage.confirmAction', { action: t(`page.storage.actions.${pending.value.kind === 'job' ? 'retry' : pending.value.body.action}`) }) : ''));
const alertCommand = computed(() => pending.value?.kind === 'instance' && pending.value.body.action === 'fallback_alert');
const unitOf = (instance: DeepReadonly<InstanceHealth>): QuotaUnit => units.value[instance.id] ?? defaultQuotaUnit(instance.limit_bytes);
function editLimit(instance: DeepReadonly<InstanceHealth>, value: string) {
  units.value[instance.id] = unitOf(instance);
  limits.value[instance.id] = value;
}
const minQuotaBytes = (instance: DeepReadonly<InstanceHealth>) => instance.used_bytes + instance.reserved_bytes;
// A quota may not drop below what is already used or reserved.
function quota(instance: DeepReadonly<InstanceHealth>) {
  const unit = unitOf(instance);
  const raw = limits.value[instance.id] ?? formatQuotaPlaceholder(instance.limit_bytes, unit);
  const limit = parseQuotaBytes(raw, unit);
  return limit !== undefined && limit >= minQuotaBytes(instance) ? limit : undefined;
}
function quotaHintText(instance: DeepReadonly<InstanceHealth>) {
  const min = format.value.bytes(minQuotaBytes(instance));
  const converted = quota(instance);
  return converted === undefined
    ? t('page.storage.quotaMinimumOnly', { min })
    : t('page.storage.quotaPreview', { min, value: format.value.bytes(converted) });
}
function alertText(instance: DeepReadonly<InstanceHealth>) {
  return alerts.value[instance.id] ?? String(instance.alert_percent);
}
function alertPercent(instance: DeepReadonly<InstanceHealth>) {
  const text = alertText(instance);
  const value = Number(text);
  return /^\d{1,3}$/u.test(text) && value >= 1 && value <= 100 ? value : undefined;
}
watch(data, current => {
  for (const instance of current?.instances ?? []) {
    if (instance.alert_percent !== undefined && instance.alert_percent === alertPercent(instance)) delete alerts.value[instance.id];
  }
});
watch(error, code => {
  if (code === 'forbidden' || code === 'unauthenticated') {
    alerts.value = {};
    limits.value = {};
    units.value = {};
  }
});
const pendingInstance = computed(() =>
  pending.value?.kind === 'instance'
    ? data.value?.instances.find((item) => item.id === pending.value?.id)
    : undefined,
);
const objectColumns = computed(() => [
  { key: 'id', title: t('page.storage.objectIdLabel') },
  { key: 'state', title: t('page.common.status') },
  { key: 'replicas', title: t('page.storage.replicasLabel') },
  { key: 'reason', title: t('page.storage.reason') },
]);
const failureColumns = computed(() => [
  { key: 'id', title: t('page.storage.jobId') },
  { key: 'state', title: t('page.common.status') },
  { key: 'attempts', title: t('page.storage.attemptsLabel') },
  { key: 'error', title: t('page.storage.errorCodeLabel') },
  { key: 'next', title: t('page.storage.nextAttemptLabel') },
  { key: 'action', title: t('page.common.operation') },
]);
// Ant Design Vue types table rows as Record<string, any>; each row comes from this page's typed data source.
</script>

<template>
  <AdminPage :title="t('page.storage.title')" :description="t('page.storage.description')">
    <template #extra>
      <Space>
        <Button :disabled="locked" :loading="loading" @click="reload()">{{ t('page.common.refresh') }}</Button>
        <Button :disabled="locked" @click="firstPage">{{ t('page.common.firstPage') }}</Button>
      </Space>
    </template>
    <div class="flex flex-col gap-4">
      <TransferPolicyCard @access="transferPolicyAllowed = $event" @edit-state="transferPolicyEdits = $event" />
      <div aria-live="polite">
        <Alert v-if="showOperationsError && error" type="error" show-icon role="alert" :message="errorText(error)" />
        <Alert v-else-if="completed" type="success" show-icon role="status" :message="t('page.storage.completed')" />
      </div>
      <Card v-if="loading && !data" :bordered="false" :loading="true" />
      <template v-if="data">
        <Card v-if="data.intake?.length" :title="t('page.storage.trust.intake')" :bordered="false">
          <ul class="grid gap-2 md:grid-cols-2">
            <li v-for="row in data.intake" :key="`${row.scope }/${ row.class}`">
              <bdi>{{ row.scope }}</bdi> · {{ t(`page.storage.trust.${row.class}`) }} · {{ t(`page.storage.trust.${row.mode}`) }}
              <p v-if="row.reason" class="text-sm">{{ label(`page.storage.trust.${row.reason}`) }}</p>
              <p class="text-sm">{{ t('page.storage.trust.budget', { count: format.number(row.contribution_accounts), size: format.bytes(row.max_file_bytes) }) }}</p>
            </li>
          </ul>
        </Card>
        <Card :bordered="false">
          <div class="grid gap-4 sm:grid-cols-3">
            <Statistic v-for="(value, key) in data.jobs" :key="key" :title="label(`page.storage.jobStates.${String(key)}`)" :value="format.number(value)" />
          </div>
          <p class="text-muted-foreground mt-3 text-sm">{{ t('page.storage.updated', { time: format.dateTime(data.generated_at) }) }}</p>
        </Card>
        <Card :bordered="false">
          <Tabs v-model:active-key="tab">
            <TabPane key="instances" :tab="t('page.storage.instances')">
              <p v-if="data.instances.length === 0" class="text-muted-foreground">{{ t('page.common.empty') }}</p>
              <div class="grid gap-4 xl:grid-cols-2">
                <article v-for="instance in data.instances" :key="instance.id" class="rounded border p-4">
                  <header class="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h2 class="break-all font-mono text-sm font-semibold"><bdi>{{ instanceTitle(instance) }}</bdi></h2>
                    <Tag :color="instance.state === 'active' ? 'green' : instance.state === 'revoked' ? 'red' : 'orange'">{{ label(`page.storage.states.${instance.state}`) }}</Tag>
                  </header>
                  <p v-if="instance.adapter === 'bhpan'" class="text-sm">{{ t(instance.trusted ? 'page.storage.trust.trusted' : 'page.storage.trust.untrusted') }}</p>
                  <p v-if="instance.capacity_warning" role="alert" class="text-sm">{{ t('page.storage.trust.warning') }}</p>
                  <p v-if="instance.reason && te(`page.storage.reasons.${instance.reason}`)" class="mb-2 text-sm">{{ t(`page.storage.reasons.${instance.reason}`) }}</p>
                  <div class="grid grid-cols-2 gap-3">
                    <Statistic :title="t('page.storage.limit')" :value="format.bytes(instance.limit_bytes)" />
                    <Statistic :title="t('page.storage.used')" :value="format.bytes(instance.used_bytes)" />
                    <Statistic :title="t('page.storage.reserved')" :value="format.bytes(instance.reserved_bytes)" />
                    <Statistic :title="t('page.storage.available')" :value="format.bytes(instance.available_bytes)" />
                  </div>
                  <p class="text-muted-foreground mt-3 text-sm">{{ t('page.storage.authorizationExpiry', { time: format.dateTime(instance.authorization_expires_at) }) }}</p>
                  <Form v-if="instance.alert_percent !== undefined && instance.fallback_limit_bytes !== undefined" layout="vertical" class="mt-3" @submit.prevent="saveFallbackAlert(instance, alertPercent(instance))">
                    <FormItem
                      :label="t('page.storage.fallbackAlertInput')"
                      :html-for="`storage-alert-${instance.id}`"
                      :extra="t('page.storage.fallbackAlertBudget', { limit: format.bytes(instance.fallback_limit_bytes) })"
                      :validate-status="alertPercent(instance) === undefined ? 'error' : undefined"
                      :help="alertPercent(instance) === undefined ? t('page.storage.fallbackAlertInvalid') : undefined"
                    >
                      <AmountDraft :before="String(instance.alert_percent)" :invalid="alertPercent(instance) === undefined" :id="`storage-alert-${instance.id}`" :value="alertText(instance)" inputmode="numeric" :disabled="locked" @update:value="alerts[instance.id] = $event" />
                    </FormItem>
                    <Button html-type="submit" :disabled="locked || alertPercent(instance) === undefined || alertPercent(instance) === instance.alert_percent">{{ t('page.storage.actions.fallback_alert') }}</Button>
                  </Form>
                  <Space class="mt-3" wrap>
                    <Button v-if="instance.adapter === 'bhpan' && instance.state !== 'revoked'" :disabled="locked || (!instance.trusted && (!instance.trust_consent || Date.parse(instance.trust_consent.until) <= Date.now()))" @click="prepareInstance(instance, instance.trusted ? 'untrust' : 'trust')">
                      {{ t(instance.trusted ? 'page.storage.actions.untrust' : 'page.storage.actions.trust') }}
                    </Button>
                    <Button v-if="instance.state === 'active'" :disabled="locked" @click="prepareInstance(instance, 'pause')">{{ t('page.storage.actions.pause') }}</Button>
                    <Button v-if="instance.state === 'paused'" :disabled="locked" @click="prepareInstance(instance, 'resume')">{{ t('page.storage.actions.resume') }}</Button>
                    <Button v-if="['active', 'paused'].includes(instance.state)" :disabled="locked" @click="prepareInstance(instance, 'drain')">{{ t('page.storage.actions.drain') }}</Button>
                    <Button v-if="instance.state !== 'revoked'" danger :disabled="locked" @click="prepareInstance(instance, 'revoke')">{{ t('page.storage.actions.revoke') }}</Button>
                  </Space>
                  <Form layout="vertical" class="mt-3" @submit.prevent="prepareInstance(instance, 'quota', quota(instance))">
                    <FormItem :label="t('page.storage.quotaInput')" :extra="quotaHintText(instance)" :validate-status="quota(instance) === undefined ? 'error' : undefined" class="mb-2" :html-for="`storage-quota-${instance.id}`">
                      <div class="flex flex-wrap gap-2">
                        <AmountDraft
                          :id="`storage-quota-${instance.id}`"
                          :before="limits[instance.id] === undefined ? '' : formatQuotaPlaceholder(instance.limit_bytes, unitOf(instance))"
                          :placeholder="formatQuotaPlaceholder(instance.limit_bytes, unitOf(instance))"
                          :value="limits[instance.id] ?? ''"
                          :invalid="quota(instance) === undefined"
                          inputmode="decimal"
                          :disabled="locked"
                          @update:value="editLimit(instance, $event)"
                        />
                        <Select
                          :value="unitOf(instance)"
                          class="w-44 max-w-full"
                          :aria-label="t('page.storage.quotaUnit')"
                          :disabled="locked"
                          :options="quotaUnits.map((value) => ({ value, label: t(`page.storage.quotaUnits.${value}`) }))"
                          @update:value="(val) => { units[instance.id] = val as QuotaUnit; }"
                        />
                      </div>
                    </FormItem>
                    <Button html-type="submit" :disabled="locked || quota(instance) === undefined">{{ t('page.storage.actions.quota') }}</Button>
                  </Form>
                </article>
              </div>
            </TabPane>
            <TabPane key="objects" :tab="t('page.storage.objects')">
              <Table :columns="objectColumns" :data-source="[...data.objects]" :pagination="false" row-key="id" size="middle" :scroll="{ x: 640 }" :locale="{ emptyText: t('page.common.empty') }">
                <template #bodyCell="{ column, record }">
                  <template v-if="column.key === 'id'"><bdi class="break-all font-mono text-xs">{{ record.id }}</bdi></template>
                  <template v-else-if="column.key === 'state'"><Tag :color="stateColor(record.state)">{{ label(`page.storage.states.${record.state}`) }}</Tag></template>
                  <template v-else-if="column.key === 'replicas'">{{ t('page.storage.replicas', { healthy: format.number(record.healthy), desired: format.number(record.desired), missing: format.number(record.missing) }) }}</template>
                  <template v-else-if="column.key === 'reason'">{{ record.reason && te(`page.storage.reasons.${record.reason}`) ? t(`page.storage.reasons.${record.reason}`) : '' }}</template>
                </template>
              </Table>
              <Button class="mt-4" :disabled="locked || !data.next_cursor" @click="nextObjects">{{ t('page.common.next') }}</Button>
            </TabPane>
            <TabPane key="failures" :tab="t('page.storage.failures')">
              <Table :columns="failureColumns" :data-source="[...data.failures]" :pagination="false" row-key="id" size="middle" :scroll="{ x: 720 }" :locale="{ emptyText: t('page.common.empty') }">
                <template #bodyCell="{ column, record }">
                  <template v-if="column.key === 'id'"><bdi class="break-all font-mono text-xs">{{ record.id }}</bdi><div class="text-muted-foreground break-all font-mono text-xs">{{ record.object_id }}</div></template>
                  <template v-else-if="column.key === 'state'"><Tag :color="record.state === 'blocked' ? 'red' : 'default'">{{ label(`page.storage.states.${record.state}`) }}</Tag></template>
                  <template v-else-if="column.key === 'attempts'">{{ format.number(record.attempts) }}</template>
                  <template v-else-if="column.key === 'error'"><span class="font-mono text-xs">{{ record.error_code }}</span></template>
                  <template v-else-if="column.key === 'next'">{{ record.state === 'blocked' ? '' : format.dateTime(record.next_attempt) }}</template>
                  <template v-else-if="column.key === 'action'"><Button size="small" :disabled="locked || record.state !== 'blocked'" @click="prepareJob(record as JobFailure)">{{ t('page.storage.actions.retry') }}</Button></template>
                </template>
              </Table>
              <Button class="mt-4" :disabled="locked || !data.failures_next_cursor" @click="nextFailures">{{ t('page.common.next') }}</Button>
            </TabPane>
          </Tabs>
        </Card>
      </template>
    </div>
    <Modal :open="pending !== null && (!alertCommand || uncertain)" :title="confirmation" :closable="!sending && !uncertain" :mask-closable="false" :keyboard="!sending && !uncertain" :confirm-loading="sending" :ok-text="t(uncertain ? 'page.common.retryOriginal' : 'page.common.confirm')" :cancel-text="t('page.common.cancel')" :cancel-button-props="{ disabled: sending || uncertain }" @ok="submit" @cancel="cancel">
      <p class="break-all font-mono text-xs"><bdi>{{ pendingInstance ? instanceTitle(pendingInstance) : pending?.id }}</bdi></p>
      <p>{{ t('page.storage.confirmHint') }}</p>
      <template v-if="pending?.kind === 'instance' && pending.body.action === 'quota'">
        <p>{{ t('page.storage.newQuota', { value: format.bytes(pending.body.limit_bytes ?? 0) }) }}</p>
        <p v-if="pendingInstance" class="text-muted-foreground text-xs">{{ t('page.storage.quotaMinimumOnly', { min: format.bytes(minQuotaBytes(pendingInstance)) }) }}</p>
      </template>
      <p v-if="pending?.kind === 'instance' && pending.body.action === 'revoke'">{{ t('page.storage.revokeHint') }}</p>
      <Alert v-if="error" class="mt-2" type="error" show-icon :message="errorText(error)" />
      <Alert v-if="uncertain" class="mt-2" type="warning" show-icon :message="t('page.common.uncertain')" />
    </Modal>
  </AdminPage>
</template>
