<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Table, Tag } from 'ant-design-vue';
import type { ScopedInfiniteQueryResult } from '#/shared/composables/async';
import type { Job } from './api';

defineProps<{ jobs: ScopedInfiniteQueryResult<Job> }>();
const { t, te } = useI18n();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
const jobColumns = computed(() => [
  { key: 'kind', title: t('page.verification.jobKind') },
  { key: 'state', title: t('page.common.status') },
  {
    dataIndex: 'attempts',
    key: 'attempts',
    title: t('page.verification.attempts'),
  },
  { key: 'code', title: t('page.verification.resultCode') },
]);
</script>

<template>
  <Table
    :columns="jobColumns"
    :data-source="jobs.items.value"
    :pagination="false"
    row-key="id"
    size="middle"
    :loading="jobs.status.value === 'loading' && !jobs.appending.value"
    :scroll="{ x: 560 }"
    :locale="{ emptyText: t('page.common.empty') }"
  >
    <template #bodyCell="{ column, record }">
      <template v-if="column.key === 'kind'">
        {{ label(`page.verification.jobKinds.${record.kind}`) }}
      </template>
      <template v-else-if="column.key === 'state'">
        <Tag :color="record.state === 'failed' ? 'red' : 'default'">
          {{ label(`page.verification.jobStates.${record.state}`) }}
        </Tag>
      </template>
      <template v-else-if="column.key === 'code'">
        <span class="font-mono text-xs">{{ record.code }}</span>
      </template>
    </template>
  </Table>
</template>
