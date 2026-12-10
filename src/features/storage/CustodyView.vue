<script setup lang="ts">
import type { CustodyBinding } from '@stuhelper/sdk/domains/storage';

import { computed, ref } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Select, Space, Table, Tag } from 'ant-design-vue';

import { useCapabilities } from '#/shared/capabilities';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';

import CustodyTermPolicyCard from './CustodyTermPolicyCard.vue';
import { adapterName } from './quota';
import { useCustody } from './useCustody';

// Custody requests of all users. Administrators may resume an original
// operation but never consent on a user's behalf or read passwords.
const { t, te } = useI18n();
const capabilities = useCapabilities();
const format = useFormat();
const errorText = useErrorText();
const { data, loading, sending, error, recovery, reload, resume, recover } = useCustody();
const stateChoices = ['pending', 'ready', 'blocked', 'credentials_required'] as const;
const stateFilter = useEnumRouteQuery('state', ['', ...stateChoices] as const, '');
const policyAllowed = ref(false);
const showRecords = computed(() => error.value !== 'forbidden' || !policyAllowed.value);
const locked = computed(() => loading.value || sending.value || !!recovery.value);
useLeaveGuard(() => (recovery.value ? t('page.common.leaveUncertain') : (sending.value ? t('page.common.leaveUnsaved') : '')));
const label = (key: string) => (te(key) ? t(key) : t('page.contribution.unknown'));
const stateFilterOptions = computed(() => [
  { value: '', label: t('page.common.all') },
  ...stateChoices.map((value) => ({ value, label: label(`page.custody.states.${value}`) })),
]);
const visibleItems = computed(() => {
  const items = data.value?.items ?? [];
  return stateFilter.value ? items.filter((item) => item.state === stateFilter.value) : items;
});
const columns = computed(() => [
  { key: 'id', title: t('page.custody.binding') },
  { key: 'state', title: t('page.common.status') },
  { key: 'until', title: t('page.custody.until') },
  { key: 'reason', title: t('page.custody.lastError') },
  { key: 'action', title: t('page.common.operation') },
]);
// Ant Design Vue types table rows as Record<string, any>; each row comes from this page's typed data source.
</script>

<template>
  <AdminPage :title="t('page.custody.title')" :description="t('page.custody.intro')">
    <template #extra>
      <Button v-if="showRecords" :disabled="locked" :loading="loading" @click="reload('')">{{ t('page.common.refresh') }}</Button>
    </template>
    <div class="flex flex-col gap-4">
      <CustodyTermPolicyCard
        v-if="capabilities.has('storage.custody.operations.policy.manage')"
        @access="policyAllowed = $event"
      />
      <div v-if="showRecords" aria-live="polite">
        <Alert v-if="error && !recovery" type="error" show-icon role="alert" :message="errorText(error)" />
        <Alert v-if="recovery" type="warning" show-icon :message="t('page.custody.uncertain')">
          <template #action>
            <Button size="small" :disabled="loading || sending" @click="recover">{{ t('page.custody.retryRecovery') }}</Button>
          </template>
        </Alert>
      </div>
      <Card v-if="showRecords" :bordered="false">
        <div class="mb-3 flex justify-end">
          <Select
            v-model:value="stateFilter"
            class="min-w-40"
            :aria-label="t('page.common.status')"
            :options="stateFilterOptions"
          />
        </div>
        <Table :columns="columns" :data-source="[...visibleItems]" :pagination="false" row-key="id" size="middle" :loading="loading" :scroll="{ x: 720 }" :locale="{ emptyText: t('page.common.empty') }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'id'"><span class="me-2">{{ adapterName(record.adapter) }}</span><bdi class="break-all font-mono text-xs">{{ record.id }}</bdi></template>
            <template v-else-if="column.key === 'state'"><Tag :color="record.state === 'ready' ? 'green' : record.state === 'pending' ? 'orange' : 'red'">{{ label(`page.custody.states.${record.state}`) }}</Tag></template>
            <template v-else-if="column.key === 'until'">{{ format.dateTime(record.authorization_expires_at) }}</template>
            <template v-else-if="column.key === 'reason'">{{ record.last_error ? label(`page.custody.reasons.${record.last_error}`) : '' }}</template>
            <template v-else-if="column.key === 'action'">
              <Button v-if="record.state === 'pending' || record.state === 'blocked'" size="small" :disabled="locked" @click="resume(record as CustodyBinding)">{{ t('page.custody.resume') }}</Button>
            </template>
          </template>
        </Table>
        <Space class="mt-4">
          <Button v-if="data?.next_cursor" :disabled="locked" @click="reload(data.next_cursor)">{{ t('page.common.next') }}</Button>
        </Space>
      </Card>
    </div>
  </AdminPage>
</template>
