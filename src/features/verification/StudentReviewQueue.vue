<script setup lang="ts">
import { computed } from 'vue';
import { applicationStates } from './verificationLists';
import { Button, Form, FormItem, Select, Table, Tag } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '#/shared/format';
import { stateColor } from '#/shared/ui/state-color';
import type { Application } from './api';

const { t, te } = useI18n();
const format = useFormat();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}

defineProps<{ rows: Application[]; locked: boolean; loading: boolean }>();
const emit = defineEmits<{ refresh: []; open: [row: Application] }>();
const stateFilter = defineModel<'' | Application['state']>('stateFilter', { required: true });
const stateOptions = computed(() => [
  { value: '', label: t('page.common.all') },
  ...applicationStates.map((value) => ({ value, label: label(`page.verification.states.${value}`) })),
]);

const applicationColumns = computed(() => [
  { key: 'method', title: t('page.verification.method') },
  { key: 'study', title: t('page.verification.study') },
  { key: 'state', title: t('page.common.status') },
  { key: 'updated', title: t('page.common.updatedAt') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <Form layout="inline" class="mb-4 flex flex-wrap gap-y-2">
    <FormItem :label="t('page.common.status')" html-for="verification-state-filter">
      <Select id="verification-state-filter" v-model:value="stateFilter" class="w-44 max-w-full" :disabled="locked" :options="stateOptions" />
    </FormItem>
    <FormItem>
      <Button :disabled="locked" @click="emit('refresh')">{{ t('page.common.refresh') }}</Button>
    </FormItem>
  </Form>
  <Table
    :columns="applicationColumns"
    :data-source="rows"
    :pagination="false"
    row-key="id"
    size="middle"
    :loading="loading"
    :scroll="{ x: 640 }"
    :locale="{ emptyText: t('page.verification.noApplications') }"
  >
    <template #bodyCell="{ column, record }">
      <template v-if="column.key === 'method'">
        {{ label(`page.verification.methods.${record.method}`) }}
      </template>
      <template v-else-if="column.key === 'study'">
        {{ label(`page.verification.stages.${record.stage}`) }} ·
        {{ label(`page.verification.kinds.${record.kind}`) }}
      </template>
      <template v-else-if="column.key === 'state'">
        <Tag :color="stateColor(record.state)">{{ label(`page.verification.states.${record.state}`) }}</Tag>
      </template>
      <template v-else-if="column.key === 'updated'">
        {{ format.dateTime(record.updated_at) }}
      </template>
      <template v-else-if="column.key === 'action'">
        <Button
          type="link"
          size="small"
          :disabled="locked"
          @click="emit('open', record as Application)"
        >
          {{ t('page.verification.review') }}
        </Button>
      </template>
    </template>
  </Table>
</template>
