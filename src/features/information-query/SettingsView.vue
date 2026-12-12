<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { QuerySettings, QuerySettingsUpdate } from './api';

import { computed, onMounted, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Checkbox, Form, FormItem } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { settingsRetention, useInformationQuery } from './api';

const { t } = useI18n();
const api = useInformationQuery();
const loaded = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "information-query", "SettingsView", "loaded"], api.settings.bind(api));
const current = ref<QuerySettings>();
const bot = ref(false);
const retention = ref<number>();
const pause = ref(false);
const saved = ref(false);
const update = useMutation({ onDenied: () => {
  current.value = undefined;
  void loaded.reload();
} });
const busy = computed(() => update.busy.value || update.uncertain.value);
const changed = computed(() => current.value !== undefined && (
  bot.value !== current.value.bot_enabled || retention.value !== current.value.retention_months ||
  pause.value !== current.value.prune_paused
));
useLeaveGuard(() => update.uncertain.value ? t('page.common.leaveUncertain') : (changed.value || update.busy.value ? t('page.common.leaveUnsaved') : ''));

function apply(value: QuerySettings) {
  current.value = value;
  bot.value = value.bot_enabled;
  retention.value = value.retention_months;
  pause.value = value.prune_paused;
}
watch(loaded.data, value => { if (value) apply(value); });
function reload() {
  current.value = undefined;
  saved.value = false;
  update.dismiss();
  void loaded.reload();
}
onMounted(reload);
const validRetention = computed(() => Number.isInteger(retention.value) && retention.value! >= settingsRetention.minimum && retention.value! <= settingsRetention.maximum);
async function save() {
  const revision = current.value?.revision;
  if (!revision || retention.value === undefined || !validRetention.value || !changed.value || busy.value) return;
  saved.value = false;
  const body: QuerySettingsUpdate = {
    expected_revision: revision, bot_enabled: bot.value, retention_months: retention.value, prune_paused: pause.value,
  };
  const result = await update.run('information-query-settings', body, (value, key) => api.updateSettings(value, key));
  if (result) {
    apply(result);
    saved.value = true;
  }
}
async function retry() {
  const result = await update.retry() as QuerySettings | undefined;
  if (result) {
    apply(result);
    saved.value = true;
  }
}
</script>

<template>
  <AdminPage :title="t('informationQuerySettings.title')">
    <Card :bordered="false" class="max-w-2xl">
      <LoadState v-if="!current" :status="loaded.status.value" :error="loaded.error.value" @retry="reload" />
      <Form v-else layout="vertical" @submit.prevent="save">
        <FormItem :extra="current.bot_configured ? undefined : t('informationQuerySettings.botUnavailable')">
          <Checkbox v-model:checked="bot" :disabled="busy || !current.bot_configured">{{ t('informationQuerySettings.bot') }}</Checkbox>
        </FormItem>
        <FormItem :label="t('informationQuerySettings.retention')" html-for="query-retention-months">
          <NumericDraft :before="current.retention_months" id="query-retention-months" v-model:value="retention" :minimum="settingsRetention.minimum" :maximum="settingsRetention.maximum" :disabled="busy" />
        </FormItem>
        <FormItem>
          <Checkbox v-model:checked="pause" :disabled="busy">{{ t('informationQuerySettings.pause') }}</Checkbox>
        </FormItem>
        <MutationAlert
          :busy="update.busy.value" :error="update.error.value" :uncertain="update.uncertain.value"
          :success="saved ? t('page.common.saved') : ''" @retry="retry"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="busy || !changed || !validRetention">{{ t('page.common.save') }}</Button>
          <Button v-if="update.error.value === 'conflict'" :disabled="busy" @click="reload">{{ t('page.common.retry') }}</Button>
        </div>
      </Form>
    </Card>
  </AdminPage>
</template>
