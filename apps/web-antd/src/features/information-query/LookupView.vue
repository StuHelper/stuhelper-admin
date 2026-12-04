<script setup lang="ts">
import { ref, watch } from 'vue';
import { useRoute } from 'vue-router';

import { useI18n } from '@vben/locales';

import { Card, TabPane, Tabs } from 'ant-design-vue';

import AdminPage from '#/shared/ui/AdminPage.vue';

import AuditView from './AuditView.vue';
import DomainLookup from './DomainLookup.vue';
import UserSearch from './UserSearch.vue';

const { t } = useI18n();
const route = useRoute();
const activeTab = ref('query');
watch(() => route.query.tab, tab => { activeTab.value = tab === 'audit' ? 'audit' : 'query'; }, { immediate: true });
</script>

<template>
  <AdminPage :title="t('page.lookup.title')" :description="t('page.lookup.intro')">
    <Tabs v-model:active-key="activeTab">
      <TabPane key="query" :tab="t('page.lookup.queryTab')">
        <Card :bordered="false">
          <UserSearch />
        </Card>
      </TabPane>
      <TabPane key="records" :tab="t('page.userSearch.advanced')">
        <DomainLookup />
      </TabPane>
      <TabPane key="audit" :tab="t('page.lookup.auditTab')">
        <AuditView />
      </TabPane>
    </Tabs>
  </AdminPage>
</template>
