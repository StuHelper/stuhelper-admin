<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from '@vben/locales';

import { Card, Empty } from 'ant-design-vue';

import { runtimeSettings } from '#/navigation';
import { routeCapabilityAvailable, useCapabilities } from '#/shared/capabilities';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useNavigation } from '#/shared/navigation';
import AdminPage from '#/shared/ui/AdminPage.vue';

import OpsAlertPolicyCard from './OpsAlertPolicyCard.vue';

const { t } = useI18n();
const capabilities = useCapabilities();
const navigation = useNavigation();
const opsAlertAllowed = ref(false);
const opsAlertEdits = ref<'clean' | 'uncertain' | 'unsaved'>('clean');
const available = computed(() => runtimeSettings.filter(({ path }) =>
  navigation.canShow(path) && routeCapabilityAvailable(path, capabilities.has)));

useLeaveGuard(() => {
  if (opsAlertEdits.value === 'uncertain') return t('page.common.leaveUncertain');
  return opsAlertEdits.value === 'unsaved' ? t('page.common.leaveUnsaved') : '';
});
</script>

<template>
  <AdminPage :title="t('navigation.operations')">
    <div class="flex flex-col gap-4">
      <ul v-if="available.length > 0" class="grid gap-4 md:grid-cols-2">
        <li v-for="item in available" :key="item.path" class="min-w-0">
          <Card :bordered="false">
            <RouterLink :to="item.path" class="text-primary hover:underline">{{ t(item.title) }}</RouterLink>
          </Card>
        </li>
      </ul>
      <OpsAlertPolicyCard @access="opsAlertAllowed = $event" @edit-state="opsAlertEdits = $event" />
      <Empty v-if="available.length === 0 && !opsAlertAllowed" :description="t('page.common.empty')" />
    </div>
  </AdminPage>
</template>
