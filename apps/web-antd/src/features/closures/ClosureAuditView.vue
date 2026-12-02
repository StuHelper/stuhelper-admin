<script setup lang="ts">
import type { ClosureAuditEvent } from './audit-api';

import { computed, ref, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, Form, FormItem, Input, Table } from 'ant-design-vue';

import { usePaged } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { useClosureAudit } from './audit-api';

const { t } = useI18n();
const format = useFormat();
const session = useSession();
const audit = useClosureAudit();
const errorText = useErrorText();

const closureId = ref('');
let applied = '';
const records = usePaged<ClosureAuditEvent>((after, signal) => audit(applied, after, signal));
const owner = computed(() => session.state.value === 'member' ? session.session.value?.profile.id : undefined);

function search() {
  applied = closureId.value.trim().toLowerCase();
  void records.reload();
}

watch(owner, (account, previous) => {
  records.clear();
  if (previous !== undefined) closureId.value = '';
  if (account) search();
}, { flush: 'sync', immediate: true });

const columns = computed(() => [
  { key: 'time', title: t('page.audit.time') },
  { key: 'closure', title: t('page.closures.closureId') },
  { key: 'profile', title: t('page.closures.profileId') },
  { key: 'action', title: t('page.audit.action') },
  { key: 'blocker', title: t('page.closures.blocker') },
]);
</script>

<template>
  <AdminPage :title="t('page.closureAudit.title')">
    <div class="flex flex-col gap-4">
      <Card :bordered="false">
        <Form layout="vertical" @submit.prevent="search">
          <FormItem :label="t('page.closures.closureId')" html-for="closure-audit-id">
            <Input id="closure-audit-id" v-model:value="closureId" dir="ltr" :maxlength="36" allow-clear />
          </FormItem>
          <Button type="primary" html-type="submit">{{ t('page.common.search') }}</Button>
        </Form>
      </Card>
      <Card :bordered="false">
        <LoadState
          v-if="records.items.value.length === 0"
          :status="records.status.value === 'idle' ? 'loading' : records.status.value"
          :error="records.error.value"
          :empty="true"
          :empty-text="t('page.audit.empty')"
          @retry="records.reload"
        />
        <template v-else>
          <Table
            :columns="columns"
            :data-source="records.items.value"
            :pagination="false"
            :scroll="{ x: 760 }"
            row-key="id"
            size="small"
          >
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'time'">{{ format.dateTime(record.created_at) }}</template>
              <code v-else-if="column.key === 'closure'" dir="ltr" class="break-all text-xs">{{ record.closure_id }}</code>
              <code v-else-if="column.key === 'profile'" dir="ltr" class="break-all text-xs">{{ record.profile_id ?? '—' }}</code>
              <code v-else-if="column.key === 'action'" class="text-xs">{{ record.action }}</code>
              <code v-else-if="column.key === 'blocker'" class="text-xs">{{ record.blocker ?? '—' }}</code>
            </template>
          </Table>
          <Alert
            v-if="records.error.value"
            class="mt-3"
            type="error"
            show-icon
            :message="errorText(records.error.value)"
          />
          <div v-if="records.next.value" class="mt-4 flex justify-center">
            <Button :loading="records.appending.value" @click="records.loadMore">{{ t('page.common.loadMore') }}</Button>
          </div>
        </template>
      </Card>
    </div>
  </AdminPage>
</template>
