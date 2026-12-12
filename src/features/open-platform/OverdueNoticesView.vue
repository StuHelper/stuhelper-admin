<script setup lang="ts">
import { computed, onMounted, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Table } from 'ant-design-vue';

import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { useOpenPlatformAdmin } from './api';

const { t } = useI18n();
const format = useFormat();
const session = useSession();
const errorText = useErrorText();
const api = useOpenPlatformAdmin();
const notices = useScopedInfiniteQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "open-platform", "OverdueNoticesView", "notices"], (after, signal) => api.overdue(after, signal));
onMounted(notices.reload);
watch(session.state, (state, previous) => {
  if (state === 'guest' && previous === 'member') notices.clear();
}, { flush: 'sync' });

const columns = computed(() => [
  { key: 'name', title: t('page.openPlatform.name') },
  { key: 'state', title: t('page.common.status') },
  { key: 'count', title: t('page.openPlatform.overdue.count') },
  { key: 'oldest', title: t('page.openPlatform.overdue.oldest') },
]);
</script>

<template>
  <AdminPage :title="t('page.openPlatform.overdue.title')" :description="t('page.openPlatform.overdue.intro')">
    <Card :bordered="false">
      <template #extra><RouterLink :to="{ name: 'OpenPlatform' }">{{ t('page.openPlatform.title') }}</RouterLink></template>
      <LoadState
        v-if="notices.items.value.length === 0"
        :status="notices.status.value"
        :error="notices.error.value"
        empty
        :empty-text="t('page.openPlatform.overdue.empty')"
        @retry="notices.reload"
      />
      <Table v-else :columns="columns" :data-source="notices.items.value" :pagination="false" row-key="app_id" size="small" :scroll="{ x: 640 }">
        <template #bodyCell="{ column, record }">
          <template v-if="column.key === 'name'">{{ record.app_name }}</template>
          <template v-else-if="column.key === 'state'">{{ t(`page.openPlatform.state.${record.state}`) }}</template>
          <template v-else-if="column.key === 'count'">{{ format.number(record.overdue_notices) }}</template>
          <template v-else-if="column.key === 'oldest'">{{ format.dateTime(record.oldest_notice_at) }}</template>
        </template>
      </Table>
      <Alert v-if="notices.error.value && notices.items.value.length > 0" class="mt-3" type="error" show-icon :message="errorText(notices.error.value)" />
      <Button v-if="notices.next.value" class="mt-4" :loading="notices.appending.value" @click="notices.loadMore">{{ t('page.common.loadMore') }}</Button>
    </Card>
  </AdminPage>
</template>
