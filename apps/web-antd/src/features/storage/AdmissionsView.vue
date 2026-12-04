<script setup lang="ts">
import type { components } from '#/api/storage.gen';
import type { UserMatch } from '#/features/information-query/api';

import { computed, inject, onMounted, ref, shallowRef, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, AutoComplete, Button, Card, Form, FormItem, Select, Space } from 'ant-design-vue';

import UserSearch from '#/features/information-query/UserSearch.vue';
import { parseAccountIdentifier } from '#/shared/account-jump';
import { errorCode, isDeniedCode } from '#/shared/api/errors';
import { schemaOf } from '#/shared/api/schema';
import { useAsync, useMutation, usePaged } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { sessionKey, useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import contract from '../../../../../contracts/storage.openapi.json';

type Policy = components['schemas']['ContributionAdmissionPolicy'];
type AdmissionOwner = components['schemas']['AdmissionOwner'];
type AdmissionInstance = components['schemas']['AdmissionInstance'];
type AdmissionInstancePage = components['schemas']['AdmissionInstancePage'];
type Rule = Policy['rules'][number];
const endpoint = '/api/v1/storage/contribution-admission-policy';
const schemas = contract.components.schemas;
const parser = schemaOf<Policy>(schemas, 'ContributionAdmissionPolicy');
const parseOwner = schemaOf<AdmissionOwner>(schemas, 'AdmissionOwner');
const parseInstances = schemaOf<AdmissionInstancePage>(schemas, 'AdmissionInstancePage');
const id = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const ownerId = /^owner:[a-f0-9]{64}$/;
const { t, te } = useI18n();
const errorText = useErrorText();
const format = useFormat();
const http = useHttp();
const session = inject(sessionKey, undefined);
const draft = ref<Policy>();
const baseline = shallowRef<Policy>();
const latest = shallowRef<Policy>();
const saved = ref(false);
const policy = useAsync((signal) => http.json(endpoint, parser, { signal }), { onDenied: clearSensitive });
const write = useMutation({ onDenied: clearSensitive });
const instances = usePaged<AdmissionInstance>(async (after, signal) => {
  const page = await http.json(`${endpoint}/instances`, parseInstances, { query: { limit: 50, after: after || undefined }, signal });
  return { items: page.items, next: page.next_cursor };
}, { onDenied: clearSensitive });
const ownerSelections = ref(new Map<string, UserMatch>());
const ownerPending = ref(false);
const ownerError = ref('');
let ownerRequest: AbortController | undefined;
const busy = computed(() => write.busy.value || write.uncertain.value || policy.status.value === 'loading' || ownerPending.value);
const dirty = computed(() => !!draft.value && JSON.stringify(draft.value) !== JSON.stringify(baseline.value));
const comparison = computed(() => latest.value?.revision === baseline.value?.revision ? undefined : latest.value);
const kinds = computed(() => (['contributor', 'role', 'group'] as const).map(value => ({ value, label: t(`page.admissions.${value}`) })));
const levels = computed(() => [
  { value: 'public', label: t('page.admissions.public') },
  { value: 'quarantine', label: t('page.admissions.quarantine') },
  { value: 'restricted', label: t('page.admissions.restricted') },
]);

const instanceOptions = computed(() => {
  const available = new Map(instances.items.value.map(instance => {
    const stateKey = `page.storage.states.${instance.state}`;
    return [instance.id, te(stateKey) ? `${instance.id} · ${t(stateKey)}` : instance.id];
  }));
  for (const rule of [...(baseline.value?.rules ?? []), ...(latest.value?.rules ?? []), ...(draft.value?.rules ?? [])]) {
    if (rule.instance_id && !available.has(rule.instance_id)) available.set(rule.instance_id, rule.instance_id);
  }
  return [...available].map(([value, label]) => ({ value, label }));
});

function policyGroups(kind: 'group' | 'role') {
  const values = new Set<string>();
  for (const policy of [baseline.value, latest.value, draft.value]) {
    for (const rule of policy?.rules ?? []) {
      if (rule.subject_kind === kind && rule.subject_id) values.add(rule.subject_id);
    }
    for (const member of policy?.memberships ?? []) {
      for (const id of kind === 'group' ? member.group_ids : member.role_ids) values.add(id);
    }
  }
  return [...values].toSorted().map(value => ({ value, label: value }));
}
const groupChoices = computed(() => policyGroups('group'));
const roleChoices = computed(() => policyGroups('role'));

const savedContributor: UserMatch = { account: '', nickname: '', short_id: '' };
function selectedContributor(owner: string) {
  return owner ? ownerSelections.value.get(owner) ?? savedContributor : undefined;
}
function contributorLabel(owner: string) {
  const selected = selectedContributor(owner);
  return selected?.nickname || selected?.short_id || t('page.admissions.contributor');
}

async function selectContributor(user: undefined | UserMatch, apply: (owner: string) => void) {
  ownerError.value = '';
  if (!user) {
    apply('');
    return;
  }
  const { issuer, subject } = parseAccountIdentifier(user.account);
  if (!issuer || !subject || ownerPending.value) return;
  const request = new AbortController();
  ownerRequest = request;
  ownerPending.value = true;
  try {
    const result = await http.json(`${endpoint}/owner-domain`, parseOwner, {
      method: 'POST', body: { issuer, subject }, signal: request.signal,
    });
    if (request.signal.aborted) return;
    ownerSelections.value.set(result.owner_domain, user);
    apply(result.owner_domain);
  } catch (error_) {
    if (request.signal.aborted) return;
    const error = errorCode(error_);
    if (isDeniedCode(error)) clearSensitive();
    ownerError.value = error;
  } finally {
    if (ownerRequest === request) {
      ownerPending.value = false;
      ownerRequest = undefined;
    }
  }
}
function changeRuleKind(rule: Rule, kind: Rule['subject_kind']) {
  if (rule.subject_kind === kind) return;
  rule.subject_kind = kind;
  rule.subject_id = '';
}

function snapshot(value: Policy): Policy {
  return {
    revision: value.revision,
    memberships: value.memberships.map((member) => ({
      owner_domain: member.owner_domain, role_ids: [...member.role_ids], group_ids: [...member.group_ids],
    })),
    rules: value.rules.map((rule) => ({
      subject_kind: rule.subject_kind,
      subject_id: rule.subject_id,
      ...(rule.instance_id ? { instance_id: rule.instance_id } : {}),
      levels: [...rule.levels],
    })),
  };
}

function adopt(value: Policy) {
  baseline.value = snapshot(value);
  draft.value = snapshot(value);
  latest.value = undefined;
}

function clearSensitive() {
  ownerRequest?.abort();
  ownerSelections.value.clear();
  ownerError.value = '';
  instances.clear();
  draft.value = undefined;
  baseline.value = undefined;
  latest.value = undefined;
  saved.value = false;
}

onMounted(() => {
  void reload();
  void instances.reload();
});
watch(() => session?.state.value, state => {
  if (state === 'guest') clearSensitive();
});
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

const valid = computed(() => {
  const value = draft.value;
  if (!value) return false;
  const keys = value.rules.map(r => JSON.stringify([r.subject_kind, r.subject_id, r.instance_id || '']));
  const owners = value.memberships.map(m => m.owner_domain);
  return new Set(keys).size === keys.length && new Set(owners).size === owners.length &&
    value.rules.every(r =>
      (r.subject_kind === 'contributor' ? ownerId : id).test(r.subject_id) &&
      (!r.instance_id || id.test(r.instance_id)) && r.levels.length <= 32 && r.levels.every(level => id.test(level)),
    ) &&
    value.memberships.every(m =>
      ownerId.test(m.owner_domain) && m.role_ids.length <= 20 && m.group_ids.length <= 20 &&
      [...m.role_ids, ...m.group_ids].every(value => id.test(value)),
    );
});

async function reload() {
  if (busy.value) return;
  saved.value = false;
  await policy.reload();
  if (policy.data.value) {
    if (dirty.value) latest.value = policy.data.value;
    else adopt(policy.data.value);
  }
}
function acceptRevision(keepDraft: boolean) {
  const current = comparison.value;
  if (!current || !draft.value) return;
  const previous = draft.value;
  adopt(current);
  if (keepDraft) draft.value = { ...previous, revision: current.revision };
  write.dismiss();
}
async function save() {
  if (!draft.value || !dirty.value || !valid.value || busy.value || comparison.value || write.error.value === 'conflict') return;
  saved.value = false;
  const body = snapshot(draft.value);
  const result = await write.run(`admissions:${body.revision}`, body, (value, key) =>
    http.json(endpoint, parser, { method: 'PUT', body: value, key }),
  );
  if (result) {
    adopt(result);
    saved.value = true;
  } else if (write.error.value === 'conflict') {
    await reload();
  }
}
async function retry() {
  const result = await write.retry();
  if (result) {
    // The only command returns a validated admission policy.
    adopt(result as Policy);
    saved.value = true;
  } else if (write.error.value === 'conflict') {
    await reload();
  }
}
</script>

<template>
  <AdminPage :title="t('page.admissions.title')" :description="t('page.admissions.help')">
    <LoadState
v-if="!draft || policy.status.value === 'error'"
      :status="write.error.value && !draft ? 'error' : policy.status.value"
      :error="policy.error.value || write.error.value" @retry="reload"
/>
      <Alert v-if="ownerError" type="error" show-icon role="alert" :message="errorText(ownerError)" />
      <Form v-if="draft" layout="vertical" class="flex flex-col gap-4" @submit.prevent="save">
        <MutationAlert :busy="write.busy.value" :uncertain="write.uncertain.value" :error="write.error.value" :success="saved ? t('page.common.saved') : undefined" @retry="retry" />
        <Card v-if="comparison" :title="t('page.admissions.currentRevision', { value: format.number(comparison.revision) })">
          <p>{{ t('page.admissions.compareDraft') }}</p>
          <dl class="my-3 grid gap-2">
            <dt class="font-medium">{{ t('page.admissions.rules') }}</dt>
            <dd v-for="(rule, index) in comparison.rules" :key="index" class="break-all">
              {{ t(`page.admissions.${rule.subject_kind}`) }} · <bdi>{{ rule.subject_kind === 'contributor' ? contributorLabel(rule.subject_id) : rule.subject_id }}</bdi>
              <template v-if="rule.instance_id"> · <bdi>{{ rule.instance_id }}</bdi></template>
              · {{ rule.levels.map(level => levels.find(option => option.value === level)?.label ?? level).join(' · ') }}
            </dd>
            <dt class="font-medium">{{ t('page.admissions.memberships') }}</dt>
            <dd v-for="member in comparison.memberships" :key="member.owner_domain" class="break-all">
              <bdi>{{ contributorLabel(member.owner_domain) }}</bdi>
              <template v-if="member.role_ids.length > 0"> · {{ t('page.admissions.role') }} <bdi>{{ member.role_ids.join(' · ') }}</bdi></template>
              <template v-if="member.group_ids.length > 0"> · {{ t('page.admissions.group') }} <bdi>{{ member.group_ids.join(' · ') }}</bdi></template>
            </dd>
          </dl>
          <Space wrap>
            <Button :disabled="busy" @click="acceptRevision(true)">{{ t('page.admissions.keepDraftRevision') }}</Button>
            <Button :disabled="busy" @click="acceptRevision(false)">{{ t('page.admissions.replaceDraft') }}</Button>
          </Space>
        </Card>
        <Card :title="t('page.admissions.rules')">
          <div v-for="(rule, index) in draft.rules" :key="index" class="mb-4 grid gap-2 rounded border p-3 md:grid-cols-2">
            <FormItem :label="t('page.admissions.subject')" :html-for="`admission-subject-${index}`">
              <Select :id="`admission-subject-${index}`" :value="rule.subject_kind" :options="kinds" :disabled="busy" @update:value="kind => changeRuleKind(rule, kind as Rule['subject_kind'])" />
            </FormItem>
            <FormItem :label="t(`page.admissions.${rule.subject_kind}`)" :html-for="`admission-subject-id-${index}`">
              <UserSearch
                v-if="rule.subject_kind === 'contributor'"
                :input-id="`admission-subject-id-${index}`"
                :model-value="selectedContributor(rule.subject_id)"
                :label="t('page.admissions.contributor')"
                :disabled="busy"
                selector
                @update:model-value="user => selectContributor(user, owner => { rule.subject_id = owner; })"
              />
              <AutoComplete
                v-else
                :id="`admission-subject-id-${index}`"
                v-model:value="rule.subject_id"
                :options="rule.subject_kind === 'group' ? groupChoices : roleChoices"
                :disabled="busy"
              />
            </FormItem>
            <FormItem :label="t('page.admissions.instance')" :html-for="`admission-instance-${index}`">
              <Select
                :id="`admission-instance-${index}`"
                v-model:value="rule.instance_id"
                :options="instanceOptions"
                :placeholder="t('page.common.all')"
                :loading="instances.status.value === 'loading'"
                :disabled="busy"
                option-filter-prop="label"
                show-search
                allow-clear
              />
            </FormItem>
            <FormItem :label="t('page.admissions.levels')" :html-for="`admission-levels-${index}`">
              <Select :id="`admission-levels-${index}`" v-model:value="rule.levels" mode="multiple" :options="levels" :disabled="busy" />
            </FormItem>
            <Button class="justify-self-start" danger :disabled="busy" @click="draft.rules.splice(index, 1)">{{ t('page.admissions.remove') }}</Button>
          </div>
          <LoadState
            v-if="instances.error.value"
            :status="instances.status.value"
            :error="instances.error.value"
            @retry="instances.reload"
          />
          <Space wrap>
            <Button v-if="instances.next.value" :disabled="busy" :loading="instances.appending.value" @click="instances.loadMore">{{ t('page.common.loadMore') }}</Button>
            <Button :disabled="busy || draft.rules.length === 100" @click="draft.rules.push({ subject_kind: 'contributor', subject_id: '', levels: ['public'] })">{{ t('page.admissions.addRule') }}</Button>
          </Space>
        </Card>
        <Card :title="t('page.admissions.memberships')">
          <div v-for="(member, index) in draft.memberships" :key="index" class="mb-4 grid gap-2 rounded border p-3 md:grid-cols-3">
            <FormItem :label="t('page.admissions.contributor')" :html-for="`admission-member-${index}`">
              <UserSearch
                :input-id="`admission-member-${index}`"
                :model-value="selectedContributor(member.owner_domain)"
                :label="t('page.admissions.contributor')"
                :disabled="busy"
                selector
                @update:model-value="user => selectContributor(user, owner => { member.owner_domain = owner; })"
              />
            </FormItem>
            <FormItem :label="t('page.admissions.role')" :html-for="`admission-role-${index}`">
              <Select :id="`admission-role-${index}`" v-model:value="member.role_ids" :options="roleChoices" mode="tags" :disabled="busy" />
            </FormItem>
            <FormItem :label="t('page.admissions.group')" :html-for="`admission-group-${index}`">
              <Select :id="`admission-group-${index}`" v-model:value="member.group_ids" :options="groupChoices" mode="tags" :disabled="busy" />
            </FormItem>
            <Button class="justify-self-start" danger :disabled="busy" @click="draft.memberships.splice(index, 1)">{{ t('page.admissions.remove') }}</Button>
          </div>
          <Button :disabled="busy || draft.memberships.length === 100" @click="draft.memberships.push({ owner_domain: '', role_ids: [], group_ids: [] })">{{ t('page.admissions.addMember') }}</Button>
        </Card>
        <Space wrap>
          <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!dirty || !valid || busy || !!comparison || write.error.value === 'conflict'">{{ t('page.common.save') }}</Button>
          <Button :disabled="busy" @click="reload">{{ t('page.common.refresh') }}</Button>
        </Space>
      </Form>
  </AdminPage>
</template>
