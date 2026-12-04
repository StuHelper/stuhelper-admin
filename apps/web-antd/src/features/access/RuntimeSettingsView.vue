<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from '@vben/locales';

import { Card, Empty } from 'ant-design-vue';

import { runtimeSettings } from '#/navigation';
import { routeCapability, useCapabilities } from '#/shared/capabilities';
import { useNavigation } from '#/shared/navigation';
import AdminPage from '#/shared/ui/AdminPage.vue';

const { t } = useI18n();
const capabilities = useCapabilities();
const navigation = useNavigation();
const available = computed(() => runtimeSettings.filter(({ path }) => {
  const required = routeCapability(path);
  return navigation.canShow(path) && (!required || capabilities.has(required));
}));
</script>

<template>
  <AdminPage :title="t('navigation.operations')">
    <ul v-if="available.length > 0" class="grid gap-4 md:grid-cols-2">
      <li v-for="item in available" :key="item.path" class="min-w-0">
        <Card :bordered="false">
          <RouterLink :to="item.path" class="text-primary hover:underline">{{ t(item.title) }}</RouterLink>
        </Card>
      </li>
    </ul>
    <Empty v-else :description="t('page.common.empty')" />
  </AdminPage>
</template>
