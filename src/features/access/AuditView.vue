<script setup lang="ts">
import type { Audit, AuditPage, AuditQuery } from './api';

import type { UserMatch } from '#/features/information-query/api';

import { computed, inject, onMounted, reactive, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Alert, AutoComplete, Button, Card, DatePicker, Form, FormItem, Select, Table, Tag } from 'ant-design-vue';

import UserSearch from '#/features/information-query/UserSearch.vue';
import { parseAccountIdentifier } from '#/shared/account-jump';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useDateTimeInput, wallTimeFormat } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { sessionKey } from '#/shared/session';
import AccountJumpBar from '#/shared/ui/AccountJumpBar.vue';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { useAccessAdmin } from './api';

/**
 * Administration records from every module the viewer may read, merged by time.
 * When a module cannot answer, the page says which records are missing instead
 * of presenting a partial list as complete.
 */
const { t, te } = useI18n();
const format = useFormat();
const { invalid, toInstant, zone } = useDateTimeInput();
const session = inject(sessionKey, undefined);
const api = useAccessAdmin();
const errorText = useErrorText();
const sources = ['platform', 'catalog', 'reviews', 'moderation', 'resources', 'community', 'verification', 'billing', 'qq-binding', 'open-platform', 'notifications', 'storage', 'storage-contribution'];

const sourcesParam = useOptionalRouteQuery('sources', '');
const actionParam = useOptionalRouteQuery('action', '');
const fromParam = useOptionalRouteQuery('from', '');
const untilParam = useOptionalRouteQuery('until', '');
const allowedSources = new Set(sources);
function parseSourcesParam(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => allowedSources.has(item));
}
const initialSources = parseSourcesParam(sourcesParam.value);

const filter = reactive({
  sources: initialSources,
  actor: undefined as undefined | UserMatch,
  target: undefined as undefined | UserMatch,
  action: (actionParam.value || undefined) as string | undefined,
  from: (fromParam.value || undefined) as string | undefined,
  until: (untilParam.value || undefined) as string | undefined,
});
const latestPage = shallowRef<AuditPage>();
const actions = new Set<string>();
const actionOptions = shallowRef<{ label: string; value: string }[]>([]);
let applied: AuditQuery = {};
const invalidWindow = computed(() => invalid(filter.from, filter.until));

function query(): AuditQuery {
  return { sources: filter.sources.length > 0 ? [...filter.sources] : undefined, actor: filter.actor?.account, target: filter.target?.account, action: filter.action?.trim() || undefined, from: toInstant(filter.from), until: toInstant(filter.until) };
}

const records = useScopedInfiniteQuery<Audit>(
  (s) => [s.principalId ?? 'anon', 'actor', "access", "AuditView", "records"], async (cursor, signal) => {
    // The cursor is bound to the filters and the viewer's current authorization; each page is checked again.
    const page = await api.operations(applied, cursor, signal);
    if (!signal.aborted) {
      latestPage.value = page;
      for (const item of page.items) actions.add(item.action);
      actionOptions.value = [...actions].toSorted().map(value => ({ value, label: value }));
    }
    return { items: page.items, next: page.next_cursor };
  },
  {
    onDenied: clearActions,
  },
);

function clearActions() {
  latestPage.value = undefined;
  actions.clear();
  actionOptions.value = [];
}

let appliedParams = {
  sources: [...initialSources],
  action: (actionParam.value.trim() || undefined) as string | undefined,
  from: (fromParam.value || undefined) as string | undefined,
  until: (untilParam.value || undefined) as string | undefined,
};

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

function search() {
  if (invalidWindow.value) return;
  const trimmedAction = filter.action?.trim() ?? '';
  filter.action = trimmedAction || undefined;
  appliedParams = {
    sources: [...filter.sources],
    action: filter.action,
    from: filter.from || undefined,
    until: filter.until || undefined,
  };
  sourcesParam.value = filter.sources.join(',');
  actionParam.value = trimmedAction;
  fromParam.value = filter.from ?? '';
  untilParam.value = filter.until ?? '';
  applied = query();
  latestPage.value = undefined;
  void records.reload();
}
watch([sourcesParam, actionParam, fromParam, untilParam], ([nextSourcesRaw, nextAction, nextFrom, nextUntil]) => {
  const parsedSources = parseSourcesParam(nextSourcesRaw);
  const normalizedAction = nextAction.trim() || undefined;
  const normalizedFrom = nextFrom || undefined;
  const normalizedUntil = nextUntil || undefined;
  const matchesForm =
    sameList(parsedSources, filter.sources) &&
    normalizedAction === (filter.action?.trim() || undefined) &&
    normalizedFrom === (filter.from || undefined) &&
    normalizedUntil === (filter.until || undefined);
  const matchesApplied =
    sameList(parsedSources, appliedParams.sources) &&
    normalizedAction === appliedParams.action &&
    normalizedFrom === appliedParams.from &&
    normalizedUntil === appliedParams.until;
  if (matchesForm && matchesApplied) {
    return;
  }
  filter.sources = parsedSources;
  filter.action = normalizedAction;
  filter.from = normalizedFrom;
  filter.until = normalizedUntil;
  if (invalidWindow.value) return;
  appliedParams = {
    sources: [...parsedSources],
    action: normalizedAction,
    from: normalizedFrom,
    until: normalizedUntil,
  };
  applied = query();
  latestPage.value = undefined;
  void records.reload();
});
watch(() => session?.state.value, (state) => {
  if (state === 'guest') {
    records.clear();
    clearActions();
  }
});
onMounted(search);

const resultColor: Record<string, string> = { success: 'green', denied: 'orange', failed: 'red', unknown: 'default' };
const label = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const sourceLabel = (source: string) => source === 'notifications'
  ? t('notificationSettings.title')
  : (source === 'storage-contribution'
  ? t('page.contribution.title')
  : label(`page.audit.sources.${source}`, source));
function displayPerson(person: undefined | UserMatch) {
  return person?.nickname || person?.short_id || t('page.common.notProvided');
}
const columns = computed(() => [
  { key: 'time', title: t('page.audit.time') },
  { key: 'source', title: t('page.audit.source') },
  { key: 'action', title: t('page.audit.action') },
  { key: 'actor', title: t('page.audit.actor') },
  { key: 'target', title: t('page.audit.target') },
  { key: 'result', title: t('page.audit.result') },
]);
</script>

<template>
  <AdminPage :title="t('page.audit.title')" :description="t('page.audit.intro')">
    <template #extra>
      <RouterLink :to="{ name: 'InformationLookup', query: { tab: 'audit' } }" class="text-primary hover:underline">{{ t('page.lookup.auditTab') }}</RouterLink>
    </template>
    <div class="flex flex-col gap-4">
      <Card :bordered="false">
        <Form layout="vertical" @submit.prevent="search">
          <div class="grid gap-3 md:grid-cols-3">
            <FormItem :label="t('page.audit.source')" html-for="audit-sources">
              <Select id="audit-sources" v-model:value="filter.sources" mode="multiple" allow-clear :placeholder="t('page.audit.allSources')" :options="sources.map((value) => ({ value, label: sourceLabel(value) }))" />
            </FormItem>
            <FormItem :label="t('page.audit.actor')" html-for="audit-actor"><UserSearch v-model="filter.actor" selector input-id="audit-actor" :label="t('page.audit.actor')" /></FormItem>
            <FormItem :label="t('page.audit.target')" html-for="audit-target"><UserSearch v-model="filter.target" selector input-id="audit-target" :label="t('page.audit.target')" /></FormItem>
            <FormItem :label="t('page.audit.action')" html-for="audit-action">
              <AutoComplete id="audit-action" v-model:value="filter.action" :options="actionOptions" :maxlength="128" allow-clear />
            </FormItem>
            <FormItem :label="t('page.audit.from')" :extra="t('page.common.timeZoneInput', { zone })" html-for="audit-from"><DatePicker id="audit-from" v-model:value="filter.from" show-time :value-format="wallTimeFormat" class="w-full" /></FormItem>
            <FormItem :label="t('page.audit.until')" :extra="t('page.common.timeZoneInput', { zone })" html-for="audit-until"><DatePicker id="audit-until" v-model:value="filter.until" show-time :value-format="wallTimeFormat" class="w-full" /></FormItem>
          </div>
          <Alert v-if="invalidWindow" class="mb-3" type="warning" show-icon :message="t('page.common.invalidWallTime', { zone })" />
          <Button type="primary" html-type="submit" :disabled="invalidWindow" :loading="records.status.value === 'loading' && !records.appending.value">{{ t('page.audit.applyFilters') }}</Button>
        </Form>
      </Card>
      <Alert v-if="latestPage?.partial" type="warning" show-icon role="alert" :message="t('page.audit.partial', { modules: format.list(latestPage.missing_modules.map((value) => sourceLabel(value))) })" />
      <Card :bordered="false">
        <LoadState v-if="records.items.value.length === 0" :status="records.status.value === 'idle' ? 'loading' : records.status.value" :error="records.error.value" :empty="true" :empty-text="t('page.audit.empty')" @retry="records.reload" />
        <template v-else>
          <Table :columns="columns" :data-source="records.items.value" :pagination="false" :row-key="(row: Audit) => `${row.source}:${row.id}`" size="small" :scroll="{ x: 900 }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'time'">{{ format.dateTime(record.created_at) }}</template>
              <template v-else-if="column.key === 'source'">{{ sourceLabel(record.source) }}</template>
              <template v-else-if="column.key === 'action'"><code class="text-xs">{{ record.action }}</code></template>
              <template v-else-if="column.key === 'actor'">
                <div class="flex flex-col gap-1">
                  <bdi class="break-words">{{ record.actor_label || displayPerson(record.actor === filter.actor?.account ? filter.actor : undefined) }}</bdi>
                  <AccountJumpBar :account="record.actor" />
                </div>
              </template>
              <template v-else-if="column.key === 'target'">
                <div class="flex flex-col gap-1">
                  <bdi class="break-words">{{ record.target_label || (parseAccountIdentifier(record.target).issuer ? displayPerson(record.target === filter.target?.account ? filter.target : undefined) : record.target) }}</bdi>
                  <AccountJumpBar v-if="parseAccountIdentifier(record.target).issuer" :account="record.target" />
                </div>
              </template>
              <template v-else-if="column.key === 'result'"><Tag :color="resultColor[record.result] ?? 'default'">{{ label(`page.audit.results.${record.result}`, record.result) }}</Tag></template>
            </template>
          </Table>
          <Alert v-if="records.error.value" class="mt-3" type="error" show-icon :message="errorText(records.error.value)" />
          <div class="mt-4 flex justify-center">
            <Button v-if="records.next.value" :loading="records.appending.value" @click="records.loadMore">{{ t('page.common.loadMore') }}</Button>
          </div>
        </template>
      </Card>
    </div>
  </AdminPage>
</template>
