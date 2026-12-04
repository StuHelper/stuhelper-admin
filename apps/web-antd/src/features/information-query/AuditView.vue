<script setup lang="ts">
import type { AuditFilter, Purpose } from './api';

import { computed, inject, reactive, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, DatePicker, Form, FormItem, Input, Select, Tag } from 'ant-design-vue';

import { usePagedSearch } from '#/shared/composables/pagination';
import { useDateTimeInput, wallTimeFormat } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';
import { sessionKey } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { auditActions, auditChannels, auditResults, pageSize, purposes, useInformationQuery, validTicketReference } from './api';

const { t, te } = useI18n();
const format = useFormat();
const { invalid, toInstant, zone } = useDateTimeInput();
const errorText = useErrorText();
const api = useInformationQuery();
const session = inject(sessionKey, undefined);
const form = reactive({
  school: '*', group: '*', module: '*', purpose: undefined as Purpose | undefined, ticket: '',
  actor: '', target: '', action: undefined as AuditFilter['action'],
  result: undefined as AuditFilter['result'], channel: undefined as AuditFilter['channel'],
  from: undefined as string | undefined, until: undefined as string | undefined,
});
const invalidWindow = computed(() => invalid(form.from, form.until));
const ready = computed(() => !!form.purpose && validTicketReference(form.ticket) && !invalidWindow.value);
function request(): AuditFilter | undefined {
  if (!ready.value || !form.purpose) return;
  return {
    purpose: form.purpose, ticket_reference: form.ticket.trim() || undefined,
    scope: { school: form.school.trim() || '*', group: form.group.trim() || '*', module: form.module.trim() || '*' },
    actor: form.actor.trim() || undefined, target: form.target.trim() || undefined,
    action: form.action, result: form.result, channel: form.channel,
    created_from: toInstant(form.from), created_until: toInstant(form.until), limit: pageSize,
  };
}
const audit = usePagedSearch(request, async (query, after, signal) => {
  if (!query) return { items: [], next: '' };
  const page = await api.audit({ ...query, after }, signal);
  return { items: page.items, next: page.next_cursor };
});
watch(() => session?.session.value?.profile.id, (profile, previous) => {
  if (previous && profile !== previous) audit.clear();
}, { flush: 'sync' });

const label = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const scopeText = (scope: AuditFilter['scope']) => [scope.school, scope.group, scope.module].map(part => part === '*' ? t('page.lookup.any') : part).join(' / ');
const actionText = (value: string) => t(`page.lookup.auditActions.${value.replaceAll('.', '_')}`);
const channelText = (value: string) => t(`page.lookup.auditChannels.${value}`);
const resultText = (value: string) => label(`page.audit.results.${value}`, value);
</script>

<template>
  <div class="flex flex-col gap-4">
    <Card :bordered="false">
      <Form layout="vertical" @submit.prevent="ready && audit.search()">
        <div class="grid gap-x-3 md:grid-cols-3">
          <FormItem :label="t('page.access.school')" html-for="lookup-audit-school"><Input id="lookup-audit-school" v-model:value="form.school" :maxlength="128" /></FormItem>
          <FormItem :label="t('page.access.group')" html-for="lookup-audit-group"><Input id="lookup-audit-group" v-model:value="form.group" :maxlength="128" /></FormItem>
          <FormItem :label="t('page.access.module')" html-for="lookup-audit-module"><Input id="lookup-audit-module" v-model:value="form.module" :maxlength="128" /></FormItem>
          <FormItem :label="t('page.audit.actor')" html-for="lookup-audit-actor"><Input id="lookup-audit-actor" v-model:value="form.actor" :maxlength="2048" allow-clear /></FormItem>
          <FormItem :label="t('page.audit.target')" html-for="lookup-audit-target"><Input id="lookup-audit-target" v-model:value="form.target" :maxlength="2048" allow-clear /></FormItem>
          <FormItem :label="t('page.audit.action')" html-for="lookup-audit-action">
            <Select id="lookup-audit-action" v-model:value="form.action" allow-clear :options="auditActions.map(value => ({ value, label: actionText(value) }))" />
          </FormItem>
          <FormItem :label="t('page.audit.result')" html-for="lookup-audit-result">
            <Select id="lookup-audit-result" v-model:value="form.result" allow-clear :options="auditResults.map(value => ({ value, label: resultText(value) }))" />
          </FormItem>
          <FormItem :label="t('page.lookup.channel')" html-for="lookup-audit-channel">
            <Select id="lookup-audit-channel" v-model:value="form.channel" allow-clear :options="auditChannels.map(value => ({ value, label: channelText(value) }))" />
          </FormItem>
          <FormItem :label="t('page.lookup.purpose')" required html-for="lookup-audit-purpose">
            <Select id="lookup-audit-purpose" v-model:value="form.purpose" :options="purposes.map(value => ({ value, label: t(`page.lookup.purposes.${value}`) }))" />
          </FormItem>
          <FormItem :label="t('page.audit.from')" :extra="t('page.common.timeZoneInput', { zone })" html-for="lookup-audit-from">
            <DatePicker id="lookup-audit-from" v-model:value="form.from" class="w-full" show-time :value-format="wallTimeFormat" />
          </FormItem>
          <FormItem :label="t('page.audit.until')" :extra="t('page.common.timeZoneInput', { zone })" html-for="lookup-audit-until">
            <DatePicker id="lookup-audit-until" v-model:value="form.until" class="w-full" show-time :value-format="wallTimeFormat" />
          </FormItem>
          <FormItem :label="t('page.lookup.ticket')" :extra="t('page.lookup.ticketHint')" :validate-status="validTicketReference(form.ticket) ? undefined : 'error'" html-for="lookup-audit-ticket">
            <Input id="lookup-audit-ticket" v-model:value="form.ticket" :maxlength="36" />
          </FormItem>
        </div>
        <Alert v-if="invalidWindow" class="mb-3" type="warning" show-icon :message="t('page.common.invalidWallTime', { zone })" />
        <Button type="primary" html-type="submit" :loading="audit.status.value === 'loading' && !audit.appending.value" :disabled="!ready">{{ t('page.common.search') }}</Button>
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
              <span class="text-muted-foreground text-xs">{{ scopeText(entry.scope) }}</span>
            </div>
            <div class="mt-1">{{ t('page.lookup.auditActor') }}: <bdi class="break-all font-mono text-xs">{{ entry.actor }}</bdi></div>
            <div v-if="entry.purpose">{{ t('page.lookup.purpose') }}: {{ t(`page.lookup.purposes.${entry.purpose}`) }}</div>
            <div v-if="entry.ticket_reference">{{ t('page.lookup.ticket') }}: <bdi>{{ entry.ticket_reference }}</bdi></div>
            <div>{{ t('page.lookup.auditCount', { count: format.number(entry.count) }) }}</div>
            <div v-if="entry.fields.length > 0">{{ t('page.lookup.sensitive') }}: {{ format.list(entry.fields.map(value => label(`page.lookup.categories.${value}`, value))) }}</div>
            <div v-if="entry.target_group">{{ t('page.lookup.auditChannel', { channel: channelText(entry.channel), group: entry.target_group }) }}</div>
          </li>
        </ul>
        <Alert v-if="audit.error.value" class="mt-3" type="error" show-icon :message="errorText(audit.error.value)" />
        <Button v-if="audit.next.value" class="mt-4" :loading="audit.appending.value" :disabled="audit.appending.value" @click="audit.loadMore">{{ t('page.common.loadMore') }}</Button>
      </template>
    </Card>
  </div>
</template>
