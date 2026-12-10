<script setup lang="ts">
import type { Audit, AuditFilter, UserMatch } from './api';

import { computed, inject, reactive, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, DatePicker, Form, FormItem, Select, Tag } from 'ant-design-vue';

import { usePagedSearch } from '#/shared/composables/pagination';
import { useDateTimeInput, wallTimeFormat } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { sessionKey } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { auditActions, auditChannels, auditResults, pageSize, useInformationQuery } from './api';
import UserSearch from './UserSearch.vue';

const { t, te } = useI18n();
const format = useFormat();
const { invalid, toInstant, zone } = useDateTimeInput();
const errorText = useErrorText();
const api = useInformationQuery();
const session = inject(sessionKey, undefined);
const actionParam = useOptionalRouteQuery('action', '');
const resultParam = useOptionalRouteQuery('result', '');
const channelParam = useOptionalRouteQuery('channel', '');
const fromParam = useOptionalRouteQuery('from', '');
const untilParam = useOptionalRouteQuery('until', '');
const validActions = new Set<string>(auditActions);
const validResults = new Set<string>(auditResults);
const validChannels = new Set<string>(auditChannels);

const form = reactive({
  actor: undefined as undefined | UserMatch,
  target: undefined as undefined | UserMatch,
  action: (validActions.has(actionParam.value) ? actionParam.value : undefined) as AuditFilter['action'],
  result: (validResults.has(resultParam.value) ? resultParam.value : undefined) as AuditFilter['result'],
  channel: (validChannels.has(channelParam.value) ? channelParam.value : undefined) as AuditFilter['channel'],
  from: (fromParam.value || undefined) as string | undefined,
  until: (untilParam.value || undefined) as string | undefined,
});
watch(
  () => [form.action ?? '', form.result ?? '', form.channel ?? '', form.from ?? '', form.until ?? ''] as const,
  ([act, res, ch, fr, un]) => {
    actionParam.value = act;
    resultParam.value = res;
    channelParam.value = ch;
    fromParam.value = fr;
    untilParam.value = un;
  },
);
watch(
  [actionParam, resultParam, channelParam, fromParam, untilParam],
  ([act, res, ch, fr, un]) => {
    const nextAction = (validActions.has(act) ? act : undefined) as AuditFilter['action'];
    const nextResult = (validResults.has(res) ? res : undefined) as AuditFilter['result'];
    const nextChannel = (validChannels.has(ch) ? ch : undefined) as AuditFilter['channel'];
    const nextFrom = fr || undefined;
    const nextUntil = un || undefined;
    if (
      form.action === nextAction &&
      form.result === nextResult &&
      form.channel === nextChannel &&
      form.from === nextFrom &&
      form.until === nextUntil
    ) {
      return;
    }
    form.action = nextAction;
    form.result = nextResult;
    form.channel = nextChannel;
    form.from = nextFrom;
    form.until = nextUntil;
    if (audit.status.value !== 'idle' && ready.value) {
      void audit.search();
    }
  },
);
const invalidWindow = computed(() => invalid(form.from, form.until));
const ready = computed(() => !invalidWindow.value);
function request(): AuditFilter | undefined {
  if (!ready.value) return;
  return {
    actor: form.actor?.account, target: form.target?.account,
    action: form.action, result: form.result, channel: form.channel,
    created_from: toInstant(form.from), created_until: toInstant(form.until), limit: pageSize,
  };
}
const audit = usePagedSearch(
  request,
  async (query, after, signal) => {
    if (!query) return { items: [], next: '' };
    const page = await api.audit({ ...query, after }, signal);
    return { items: page.items, next: page.next_cursor };
  },
  {
    key: (s, q) => [s.principalId ?? 'anon', 'actor', 'information-query', 'AuditView', q],
  },
);
watch(() => session?.session.value?.profile.id, (profile, previous) => {
  if (previous && profile !== previous) audit.clear();
}, { flush: 'sync' });

const label = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const auditActor = (entry: Audit) => entry.actor === form.actor?.account ? form.actor.nickname || form.actor.short_id : t('page.common.notProvided');
const actionText = (value: string) => t(`page.lookup.auditActions.${value.replaceAll('.', '_')}`);
const channelText = (value: string) => t(`page.lookup.auditChannels.${value}`);
const resultText = (value: string) => label(`page.audit.results.${value}`, value);
</script>

<template>
  <div class="flex flex-col gap-4">
    <Card :bordered="false">
      <Form layout="vertical" @submit.prevent="ready && audit.search()">
        <div class="grid gap-x-3 md:grid-cols-3">
          <FormItem :label="t('page.audit.actor')" html-for="lookup-audit-actor"><UserSearch v-model="form.actor" selector input-id="lookup-audit-actor" :label="t('page.audit.actor')" /></FormItem>
          <FormItem :label="t('page.audit.target')" html-for="lookup-audit-target"><UserSearch v-model="form.target" selector input-id="lookup-audit-target" :label="t('page.audit.target')" /></FormItem>
          <FormItem :label="t('page.audit.action')" html-for="lookup-audit-action">
            <Select id="lookup-audit-action" v-model:value="form.action" allow-clear :options="auditActions.map(value => ({ value, label: actionText(value) }))" />
          </FormItem>
          <FormItem :label="t('page.audit.result')" html-for="lookup-audit-result">
            <Select id="lookup-audit-result" v-model:value="form.result" allow-clear :options="auditResults.map(value => ({ value, label: resultText(value) }))" />
          </FormItem>
          <FormItem :label="t('page.lookup.channel')" html-for="lookup-audit-channel">
            <Select id="lookup-audit-channel" v-model:value="form.channel" allow-clear :options="auditChannels.map(value => ({ value, label: channelText(value) }))" />
          </FormItem>
          <FormItem :label="t('page.audit.from')" :extra="t('page.common.timeZoneInput', { zone })" html-for="lookup-audit-from">
            <DatePicker id="lookup-audit-from" v-model:value="form.from" class="w-full" show-time :value-format="wallTimeFormat" />
          </FormItem>
          <FormItem :label="t('page.audit.until')" :extra="t('page.common.timeZoneInput', { zone })" html-for="lookup-audit-until">
            <DatePicker id="lookup-audit-until" v-model:value="form.until" class="w-full" show-time :value-format="wallTimeFormat" />
          </FormItem>
        </div>
        <Alert v-if="invalidWindow" class="mb-3" type="warning" show-icon :message="t('page.common.invalidWallTime', { zone })" />
        <Button type="primary" html-type="submit" :loading="audit.status.value === 'loading' && !audit.appending.value" :disabled="!ready">{{ t('page.audit.applyFilters') }}</Button>
      </Form>
    </Card>
    <Card v-if="audit.status.value !== 'idle'" :bordered="false">
      <LoadState v-if="audit.items.value.length === 0" :status="audit.status.value" :error="audit.error.value" empty :empty-text="t('page.lookup.auditEmpty')" @retry="audit.reload" />
      <template v-else>
        <ul class="flex flex-col gap-3" :aria-label="t('page.lookup.auditTab')">
          <li v-for="entry in audit.items.value" :key="entry.id" class="border-border rounded-md border p-3 text-sm">
            <div class="flex flex-wrap items-center gap-2">
              <span>{{ format.dateTime(entry.created_at) }}</span>
              <span>{{ actionText(entry.action) }}</span>
              <Tag :color="entry.result === 'success' ? 'green' : entry.result === 'denied' ? 'orange' : 'default'">{{ resultText(entry.result) }}</Tag>
            </div>
            <div class="mt-1">{{ t('page.lookup.auditActor') }}: <bdi class="break-all">{{ auditActor(entry) }}</bdi></div>
            <div>{{ t('page.lookup.auditCount', { count: format.number(entry.count) }) }}</div>
            <div v-if="entry.fields.length > 0">{{ t('page.lookup.sensitive') }}: {{ format.list(entry.fields.map(value => label(`page.lookup.categories.${value}`, value))) }}</div>
            <div v-if="entry.target_group">{{ t('page.lookup.auditChannel', { channel: channelText(entry.channel), group: entry.target_group }) }}</div>
          </li>
        </ul>
        <Alert v-if="audit.error.value" class="mt-3" type="error" show-icon :message="errorText(audit.error.value)" />
        <Button v-if="audit.next.value" class="mt-4" :aria-label="t('page.common.loadMore')" :aria-busy="audit.appending.value" :loading="audit.appending.value" :disabled="audit.appending.value" @click="audit.loadMore">{{ t('page.common.loadMore') }}</Button>
      </template>
    </Card>
  </div>
</template>
