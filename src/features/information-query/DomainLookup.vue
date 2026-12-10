<script setup lang="ts">
import type { Domain, Query, Sensitive, UserMatch } from './api';

import { computed, inject, reactive, ref, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, CheckboxGroup, Form, FormItem, Input, Select, Tag, Textarea } from 'ant-design-vue';

import { useScopedQuery } from '#/shared/composables/async';
import { usePagedSearch } from '#/shared/composables/pagination';
import { useFormat } from '#/shared/format';
import { sessionKey } from '#/shared/session';
import AccountJumpBar from '#/shared/ui/AccountJumpBar.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { candidateKey, domains, kinds, mergeGroups, pageSize, sensitive, useInformationQuery } from './api';
import UserSearch from './UserSearch.vue';
const _instanceId = useId();

/**
 * Scope the query form using the current caller's capabilities. The server
 * evaluates each request with the actual scope and records it before returning data.
 */
const { t, te } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const api = useInformationQuery();
const label = (key: string, fallback: string) => (te(key) ? t(key) : fallback);
const session = inject(sessionKey, undefined);

const form = reactive({
  kind: 'name' as Query['kind'], value: '', user: undefined as undefined | UserMatch,
  domains: [] as Domain[], fields: [] as Sensitive[],
});
const capabilities = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "information-query", "DomainLookup", "capabilities", _instanceId], (signal) => api.capabilities(signal), {
  onDenied: () => {
    preview.clear();
    lookup.clear();
  },
});

const batchMode = ref(false);
const leadsText = ref('');
const leads = computed(() => leadsText.value.split(/\r?\n/).filter(line => line.length > 0));
const searchValue = computed(() => form.kind === 'account' ? form.user?.account : form.value.trim());
const catalogAllowed = computed(() => {
  const known = capabilities.data.value;
  return !batchMode.value && !!known?.account && form.kind === 'account' &&
    known.scope.school !== '*' && known.scope.group === '*' && searchValue.value === known.account;
});
const availableDomains = computed(() => {
  const known = capabilities.data.value;
  return known?.available_domains.filter(domain => known.allowed_domains.includes(domain)) ?? [];
});
const enabledDomains = computed(() => availableDomains.value.filter(domain => domain !== 'catalog' || catalogAllowed.value));
const availableFields = computed(() => {
  const known = capabilities.data.value;
  if (!known || form.domains.length === 0) return [];
  return sensitive.filter(field => form.domains.every(domain => known.allowed_fields_by_domain[domain]?.includes(field)));
});
const canUseKind = computed(() => capabilities.data.value?.available_kinds.includes(form.kind) === true);
const basicReady = computed(() =>
  canUseKind.value && form.domains.length > 0
  && form.domains.every(domain => enabledDomains.value.includes(domain)),
);
const ready = computed(() => basicReady.value && Boolean(searchValue.value));
const batchReady = computed(() => {
  const values = leads.value;
  if (form.kind === 'account') return false;
  return basicReady.value && values.length > 0 && values.length <= 20 && new Set(values).size === values.length
    && values.every(value => value.trim().length > 0 && [...value].length <= 256);
});
let initializedDomains = false;
watch(capabilities.data, (known) => {
  if (!known) return;
  const allowed = form.domains.filter(domain => enabledDomains.value.includes(domain));
  if (!initializedDomains || (form.domains.length > 0 && allowed.length === 0)) {
    form.domains = enabledDomains.value.filter(domain => domain !== 'catalog');
    initializedDomains = true;
  } else form.domains = allowed;
}, { flush: 'sync' });
watch(batchMode, (batch) => {
  if (batch && form.kind === 'account') form.kind = 'name';
}, { flush: 'sync' });
watch(catalogAllowed, (allowed) => {
  if (!allowed && form.domains.includes('catalog')) form.domains = form.domains.filter(domain => domain !== 'catalog');
}, { flush: 'sync' });
watch(availableFields, (allowed) => {
  if (capabilities.data.value) form.fields = form.fields.filter(field => allowed.includes(field));
}, { flush: 'sync' });

const preview = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "information-query", "DomainLookup", "preview", _instanceId], signal => api.preview({
  kind: form.kind, values: [...leads.value], domains: [...form.domains],
}, signal), { onDenied: () => lookup.clear() });
watch([batchMode, leadsText, form], () => preview.clear(), { deep: true, flush: 'sync' });

function request(): Query | undefined {
  if (!ready.value || !searchValue.value) return;
  return {
    kind: form.kind, value: searchValue.value, domains: [...form.domains],
    fields: form.fields.filter(field => availableFields.value.includes(field)), limit: pageSize,
  };
}
const lookup = usePagedSearch(request, async (query, after, signal) => {
  if (!query) return { items: [], next: '' };
  const result = await api.query({ ...query, ...(after ? { after } : {}) }, signal);
  return { items: [result], next: result.next_cursor };
}, { onDenied: () => preview.clear() });
const groups = computed(() => mergeGroups([], lookup.items.value.flatMap(page => page.groups)));
const unavailable = computed(() => [...new Set(lookup.items.value.flatMap(page => page.unavailable_domains))]);

void capabilities.reload();
watch(() => session?.session.value?.profile.id, (profile, previous) => {
  if (!previous || profile === previous) return;
  lookup.clear();
  preview.clear();
  form.user = undefined;
  capabilities.clear();
  if (profile) void capabilities.reload();
}, { flush: 'sync' });

async function submitLookup() {
  if (batchMode.value) {
    if (batchReady.value) await preview.reload();
  } else if (ready.value) await lookup.search();
}

</script>

<template>
  <div class="flex flex-col gap-4">
    <Card :bordered="false">
      <Form layout="vertical" @submit.prevent="submitLookup">
        <FormItem>
          <Checkbox v-model:checked="batchMode" :disabled="lookup.status.value === 'loading' || lookup.appending.value">{{ t('page.lookup.batch') }}</Checkbox>
        </FormItem>
        <div class="grid gap-3 md:grid-cols-3">
          <FormItem :label="t('page.lookup.kind')" html-for="lookup-kind">
            <Select id="lookup-kind" v-model:value="form.kind" :options="kinds.filter(value => value !== 'account' || !batchMode).map(value => ({ value, label: t(value === 'account' ? 'page.userSearch.selected' : `page.lookup.kinds.${value}`), disabled: !capabilities.data.value?.available_kinds.includes(value) }))" />
          </FormItem>
          <Alert v-if="capabilities.data.value && capabilities.data.value.available_kinds.length < kinds.length" class="md:col-span-2" type="info" :message="t('page.lookup.kindUnavailable')" />
          <FormItem v-if="batchMode" class="md:col-span-2" :label="t('page.lookup.leads')" html-for="lookup-leads" required>
            <Textarea id="lookup-leads" v-model:value="leadsText" :rows="4" autocomplete="off" />
          </FormItem>
          <FormItem v-else-if="form.kind === 'account'" class="md:col-span-2" :label="t('page.userSearch.query')" html-for="lookup-selected-user">
          <UserSearch v-model="form.user" selector input-id="lookup-selected-user" :label="t('page.userSearch.query')" />
        </FormItem>
        <FormItem v-else class="md:col-span-2" :label="t('page.lookup.value')" required html-for="lookup-value">
            <Input id="lookup-value" v-model:value="form.value" :maxlength="256" autocomplete="off" allow-clear />
          </FormItem>
        </div>
        <FormItem :label="t('page.lookup.domains')">
          <CheckboxGroup v-model:value="form.domains">
            <Checkbox v-for="domain in domains" :key="domain" :value="domain" :disabled="!enabledDomains.includes(domain)">{{ t(`page.lookup.domainNames.${domain}`) }}</Checkbox>
          </CheckboxGroup>
          <p class="text-muted-foreground mt-1 text-xs">{{ t('page.errors.catalog_self_only') }}</p>
        </FormItem>
        <FormItem v-if="!batchMode" :label="t('page.lookup.sensitive')" :extra="t('page.lookup.sensitiveHint')">
          <CheckboxGroup v-model:value="form.fields">
            <Checkbox v-for="field in sensitive" :key="field" :value="field" :disabled="!availableFields.includes(field)">{{ t(`page.lookup.categories.${field}`) }}</Checkbox>
          </CheckboxGroup>
        </FormItem>
        <LoadState v-if="capabilities.status.value !== 'ready'" class="mb-3" :status="capabilities.status.value" :error="capabilities.error.value" @retry="capabilities.reload" />
        <Button type="primary" html-type="submit" :loading="(batchMode ? preview.status.value : lookup.status.value) === 'loading'" :disabled="batchMode ? !batchReady : !ready">{{ t(batchMode ? 'page.lookup.batch' : 'page.lookup.submit') }}</Button>
      </Form>
    </Card>
    <Card v-if="batchMode && preview.status.value !== 'idle'" :bordered="false">
      <LoadState v-if="!preview.data.value" :status="preview.status.value" :error="preview.error.value" @retry="submitLookup" />
      <template v-else>
        <Alert v-if="preview.data.value.truncated" type="warning" :message="t('page.lookup.partialBatch')" />
        <Alert v-if="preview.data.value.unavailable_domains.length > 0" type="warning" :message="t('page.lookup.incomplete', { domains: format.list(preview.data.value.unavailable_domains.map(d => label(`page.lookup.domainNames.${d}`, d))) })" />
        <ol class="flex flex-col gap-3">
          <li v-for="entry in preview.data.value.entries" :key="entry.index">
            <bdi class="break-all">{{ entry.value }}</bdi>
            <p v-if="entry.candidates.length === 0">{{ t('page.lookup.empty') }}</p>
            <ul>
              <li v-for="item in entry.candidates" :key="candidateKey(item.candidate)">
                <bdi>{{ item.candidate.label.find(field => field.name === 'name' || field.name === 'nickname')?.value || t('page.lookup.candidate') }}</bdi>
                <span v-for="summary in item.domain_counts" :key="summary.domain" class="ms-2">
                  {{ t(`page.lookup.domainNames.${summary.domain}`) }} {{ summary.has_more ? t('page.lookup.atLeast', { count: format.number(summary.count) }) : format.number(summary.count) }}
                </span>
              </li>
            </ul>
            <p v-if="entry.has_more_candidates">{{ t('page.lookup.partialBatch') }}</p>
          </li>
        </ol>
      </template>
    </Card>
    <Alert v-if="!batchMode && unavailable.length > 0" type="warning" show-icon role="alert" :message="t('page.lookup.incomplete', { domains: format.list(unavailable.map((value) => label(`page.lookup.domainNames.${value}`, value))) })" />
    <Card v-if="!batchMode && lookup.status.value !== 'idle'" :bordered="false">
      <LoadState v-if="groups.length === 0" :status="lookup.status.value" :error="lookup.error.value" :empty="true" :empty-text="t('page.lookup.empty')" @retry="lookup.reload" />
      <template v-else>
        <ul class="flex flex-col gap-4" :aria-label="t('page.lookup.results')">
          <li v-for="group in groups" :key="candidateKey(group.candidate)" class="border-border rounded-md border p-3">
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{{ t('page.lookup.candidate') }}</span>
                <Tag :color="group.candidate.current ? 'green' : 'default'">{{ group.candidate.current ? t('page.lookup.current') : t('page.lookup.historical') }}</Tag>
              <span class="text-muted-foreground text-xs">{{ t('page.lookup.linkedBy', { source: label(`page.lookup.sources.${group.candidate.source}`, group.candidate.source) }) }} · {{ t('page.lookup.changedAt', { time: format.dateTime(group.candidate.changed_at) }) }}</span>
            </div>
            <div class="mt-2">
              <AccountJumpBar :account="group.candidate.account" :nickname="group.candidate.label.find(field => field.name === 'name' || field.name === 'nickname')?.value" />
            </div>
            <dl v-if="group.candidate.label.length > 0" class="mt-2 grid gap-x-4 gap-y-1 text-sm md:grid-cols-[max-content_1fr]">
              <template v-for="field in group.candidate.label" :key="field.name">
                <dt class="text-muted-foreground">{{ label(`page.lookup.fieldNames.${field.name}`, field.name) }}</dt>
                <dd class="m-0 break-all">{{ field.value }}<Tag v-if="field.masked" class="ms-1">{{ t('page.lookup.masked') }}</Tag></dd>
              </template>
            </dl>
            <p v-if="group.items.length === 0" class="text-muted-foreground mt-2 text-sm">{{ t('page.lookup.noRecords') }}</p>
            <ul v-else class="mt-3 flex flex-col gap-3">
              <li v-for="record in group.items" :key="`${record.source}:${record.id}`" class="bg-muted/40 rounded-md p-3">
                <div class="flex flex-wrap items-center gap-2">
                  <Tag color="blue">{{ label(`page.lookup.domainNames.${record.source}`, record.source) }}</Tag>
                  <Tag :color="record.current ? 'green' : 'default'">{{ record.current ? t('page.lookup.current') : t('page.lookup.historical') }}</Tag>
                  <span class="text-muted-foreground text-xs">{{ t('page.lookup.changedAt', { time: format.dateTime(record.changed_at) }) }}</span>
                </div>
                <dl class="mt-2 grid gap-x-4 gap-y-1 text-sm md:grid-cols-[max-content_1fr]">
                  <template v-for="field in record.fields" :key="field.name">
                    <dt class="text-muted-foreground">{{ label(`page.lookup.fieldNames.${field.name}`, field.name) }}</dt>
                    <dd class="m-0 break-all">
                      {{ field.value }}
                      <Tag v-if="field.masked" class="ms-1">{{ t('page.lookup.masked') }}</Tag>
                      <Tag v-if="field.category !== 'business'" class="ms-1" color="orange">{{ t(`page.lookup.categories.${field.category}`) }}</Tag>
                    </dd>
                  </template>
                </dl>
              </li>
            </ul>
          </li>
        </ul>
        <Alert v-if="lookup.error.value" class="mt-3" type="error" show-icon :message="errorText(lookup.error.value)" />
        <div class="mt-4 flex justify-center">
          <Button v-if="lookup.next.value" :loading="lookup.appending.value" :disabled="lookup.appending.value" @click="lookup.loadMore">{{ t('page.common.loadMore') }}</Button>
        </div>
      </template>
    </Card>
  </div>
</template>
