<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/storage';
import type { UserMatch } from '#/features/information-query/api';

import { computed, inject, onMounted, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Input, Select, Space } from 'ant-design-vue';

import UserSearch from '#/features/information-query/UserSearch.vue';
import { parseAccountIdentifier } from '#/shared/account-jump';
import { errorCode, isDeniedCode } from '#/shared/api/errors';
import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { sessionKey, useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { storageSchemas } from '#/shared/api/schemas/storage';

type Policy = components['schemas']['ContributionAdmissionPolicy'];
type AdmissionOwner = components['schemas']['AdmissionOwner'];
type AdmissionInstance = components['schemas']['AdmissionInstance'];
type AdmissionInstancePage = components['schemas']['AdmissionInstancePage'];
type Rule = Policy['rules'][number];
type SubjectKind = 'group' | 'role';
type SubjectCatalog = components['schemas']['ContributionAdmissionSubjectCatalog'];
const endpoint = '/api/v1/storage/contribution-admission-policy';
const subjectCatalogQuery = { include: 'subject_catalog' };
const subjectCatalogLimit = 100;
const schemas = storageSchemas;
const parser = parseSchema<Policy>(schemas, 'ContributionAdmissionPolicy');
const parseOwner = parseSchema<AdmissionOwner>(schemas, 'AdmissionOwner');
const parseInstances = parseSchema<AdmissionInstancePage>(schemas, 'AdmissionInstancePage');
const id = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const ownerId = /^owner:[a-f0-9]{64}$/;
const { locale, t, te } = useI18n();
const confirm = useConfirm();
const errorText = useErrorText();
const format = useFormat();
const http = useHttp();
const session = inject(sessionKey, undefined);
const draft = ref<Policy>();
const baseline = shallowRef<Policy>();
const latest = shallowRef<Policy>();
const saved = ref(false);
const policy = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "storage", "AdmissionsView", "policy"], (signal) => http.json(endpoint, parser, { query: subjectCatalogQuery, signal }), { onDenied: clearSensitive });
const write = useMutation({ onDenied: clearSensitive });
const instances = useScopedInfiniteQuery<AdmissionInstance>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "storage", "AdmissionsView", "instances"], async (after, signal) => {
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
const directoryKinds = computed(() => kinds.value.filter(({ value }) => value !== 'contributor'));
const directoryKind = useEnumRouteQuery<SubjectKind>('kind', ['role', 'group'] as const, 'role');
const directorySubject = ref<string>();
const directoryName = ref('');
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

function entriesFor(kind: SubjectKind): keyof SubjectCatalog {
  return kind === 'role' ? 'roles' : 'groups';
}

function legacySubjectLabel(id: string) {
  return /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/iu.test(id)
    ? t('page.admissions.unnamedSubject', { reference: id.slice(-8) })
    : id;
}

function subjectLabel(policy: Policy | undefined, kind: SubjectKind, id: string) {
  return policy?.subject_catalog?.[entriesFor(kind)].find((entry) => entry.id === id)?.name ?? legacySubjectLabel(id);
}

function subjectChoices(kind: SubjectKind) {
  const choices = new Map<string, string>();
  for (const policy of [baseline.value, latest.value, draft.value]) {
    for (const rule of policy?.rules ?? []) {
      if (rule.subject_kind === kind && rule.subject_id && !choices.has(rule.subject_id)) choices.set(rule.subject_id, legacySubjectLabel(rule.subject_id));
    }
    for (const member of policy?.memberships ?? []) {
      for (const id of kind === 'group' ? member.group_ids : member.role_ids) {
        if (!choices.has(id)) choices.set(id, legacySubjectLabel(id));
      }
    }
    for (const { id, name } of policy?.subject_catalog?.[entriesFor(kind)] ?? []) choices.set(id, name);
  }
  return [...choices]
    .map(([value, label]) => ({ value, label }))
    .toSorted((a, b) => a.label.localeCompare(b.label, locale.value));
}
const groupChoices = computed(() => subjectChoices('group'));
const roleChoices = computed(() => subjectChoices('role'));
const directoryChoices = computed(() => directoryKind.value === 'group' ? groupChoices.value : roleChoices.value);
const directoryEntries = computed(() => draft.value?.subject_catalog?.[entriesFor(directoryKind.value)] ?? []);
const stagedName = computed(() => directoryName.value.trim());
const editedEntry = computed(() => directoryEntries.value.find(({ id }) => id === directorySubject.value));
const pendingName = computed(() => directoryName.value !== (editedEntry.value?.name ?? ''));
const nameError = computed(() => {
  if (!stagedName.value) return '';
  if ([...stagedName.value].length > 128 || /\p{Cc}/u.test(stagedName.value)) return 'subjectNameInvalid';
  if (directoryEntries.value.some(({ id, name }) => id !== directorySubject.value && name === stagedName.value)) return 'subjectNameDuplicate';
  if (!editedEntry.value && directoryEntries.value.length >= subjectCatalogLimit) return 'subjectCatalogFull';
  return '';
});

function editSubject(id?: string) {
  directorySubject.value = id;
  directoryName.value = editedEntry.value?.name ?? '';
}

async function selectDirectoryEntry(kind: SubjectKind, subject?: string) {
  if (kind === directoryKind.value && subject === directorySubject.value) return;
  if (pendingName.value && !(await confirm(t('page.common.leaveUnsaved')))) return;
  directoryKind.value = kind;
  editSubject(subject);
}

function applySubjectName() {
  const catalog = draft.value?.subject_catalog;
  if (!catalog || busy.value || comparison.value || !pendingName.value || !stagedName.value || nameError.value) return;
  if (directorySubject.value && !directoryChoices.value.some(({ value }) => value === directorySubject.value)) return;
  if (editedEntry.value) editedEntry.value.name = stagedName.value;
  else catalog[entriesFor(directoryKind.value)].push({ id: directorySubject.value ?? crypto.randomUUID(), name: stagedName.value });
  editSubject();
}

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
    ...(value.subject_catalog ? { subject_catalog: {
      groups: value.subject_catalog.groups.map((entry) => ({ ...entry })),
      roles: value.subject_catalog.roles.map((entry) => ({ ...entry })),
    } } : {}),
  };
}

function mergeCatalog(current: SubjectCatalog, previous: SubjectCatalog, original?: SubjectCatalog): SubjectCatalog {
  function merge(key: keyof SubjectCatalog) {
    const prior = new Map(original?.[key].map(({ id, name }) => [id, name]));
    const entries = new Map(current[key].map((entry) => [entry.id, entry]));
    for (const entry of previous[key]) {
      if (prior.get(entry.id) !== entry.name) entries.set(entry.id, entry);
    }
    return [...entries.values()];
  }
  return { groups: merge('groups'), roles: merge('roles') };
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
  editSubject();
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
  return dirty.value || pendingName.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

const catalogConflict = computed(() => {
  const catalog = draft.value?.subject_catalog;
  return [catalog?.groups, catalog?.roles].some((entries) => entries && (
    entries.length > subjectCatalogLimit || new Set(entries.map(({ name }) => name)).size !== entries.length
  ));
});
const valid = computed(() => {
  const value = draft.value;
  if (!value || catalogConflict.value) return false;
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
    if (dirty.value || pendingName.value) latest.value = policy.data.value;
    else {
      adopt(policy.data.value);
      editSubject(directorySubject.value);
    }
  }
}
function acceptRevision(keepDraft: boolean) {
  const current = comparison.value ?? (catalogConflict.value ? baseline.value : undefined);
  if (!current || !draft.value) return;
  const previous = draft.value;
  const originalCatalog = baseline.value?.subject_catalog;
  adopt(current);
  if (keepDraft) {
    const catalog = current.subject_catalog && previous.subject_catalog
      ? mergeCatalog(current.subject_catalog, previous.subject_catalog, originalCatalog)
      : current.subject_catalog;
    draft.value = snapshot({ ...previous, revision: current.revision, subject_catalog: catalog });
  } else editSubject();
  write.dismiss();
}
async function save() {
  if (!draft.value || !dirty.value || pendingName.value || !valid.value || busy.value || comparison.value || write.error.value === 'conflict') return;
  saved.value = false;
  const body = snapshot(draft.value);
  const result = await write.run(`admissions:${body.revision}`, body, (value, key) =>
    http.json(endpoint, parser, { method: 'PUT', body: value, key, query: subjectCatalogQuery }),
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
              {{ t(`page.admissions.${rule.subject_kind}`) }} · <bdi>{{ rule.subject_kind === 'contributor' ? contributorLabel(rule.subject_id) : subjectLabel(comparison, rule.subject_kind, rule.subject_id) }}</bdi>
              <template v-if="rule.instance_id"> · <bdi>{{ rule.instance_id }}</bdi></template>
              · {{ rule.levels.map(level => levels.find(option => option.value === level)?.label ?? level).join(' · ') }}
            </dd>
            <dt class="font-medium">{{ t('page.admissions.memberships') }}</dt>
            <dd v-for="member in comparison.memberships" :key="member.owner_domain" class="break-all">
              <bdi>{{ contributorLabel(member.owner_domain) }}</bdi>
              <template v-if="member.role_ids.length > 0"> · {{ t('page.admissions.role') }} <bdi>{{ member.role_ids.map(id => subjectLabel(comparison, 'role', id)).join(' · ') }}</bdi></template>
              <template v-if="member.group_ids.length > 0"> · {{ t('page.admissions.group') }} <bdi>{{ member.group_ids.map(id => subjectLabel(comparison, 'group', id)).join(' · ') }}</bdi></template>
            </dd>
          </dl>
          <Space wrap>
            <Button :disabled="busy" @click="acceptRevision(true)">{{ t('page.admissions.keepDraftRevision') }}</Button>
            <Button :disabled="busy" @click="acceptRevision(false)">{{ t('page.admissions.replaceDraft') }}</Button>
          </Space>
        </Card>
        <Card v-if="draft.subject_catalog" :title="t('page.admissions.subjectCatalog')">
          <Alert v-if="catalogConflict" class="mb-4" type="error" role="alert" :message="t('page.admissions.subjectCatalogConflict')">
            <template #action>
              <Button size="small" :disabled="busy" @click="acceptRevision(false)">{{ t('page.admissions.replaceDraft') }}</Button>
            </template>
          </Alert>
          <div class="grid gap-x-4 md:grid-cols-3">
            <FormItem :label="t('page.admissions.subject')" html-for="admission-directory-kind">
              <Select id="admission-directory-kind" :value="directoryKind" :options="directoryKinds" :disabled="busy || !!comparison" @update:value="kind => selectDirectoryEntry(kind as SubjectKind)" />
            </FormItem>
            <FormItem :label="t('page.admissions.existingSubject')" html-for="admission-directory-subject">
              <Select
                id="admission-directory-subject"
                :value="directorySubject"
                :options="directoryChoices"
                :placeholder="t('page.admissions.newSubject')"
                :disabled="busy || !!comparison"
                option-filter-prop="label"
                show-search
                allow-clear
                @update:value="value => selectDirectoryEntry(directoryKind, typeof value === 'string' ? value : undefined)"
              />
            </FormItem>
            <FormItem :label="t('page.admissions.subjectName')" html-for="admission-directory-name" :validate-status="nameError ? 'error' : undefined" :help="nameError ? t(`page.admissions.${nameError}`) : undefined">
              <Input id="admission-directory-name" v-model:value="directoryName" :aria-invalid="!!nameError" :disabled="busy || !!comparison" @press-enter.prevent="applySubjectName" />
            </FormItem>
          </div>
          <Button :disabled="busy || !!comparison || !pendingName || !stagedName || !!nameError" @click="applySubjectName">{{ t('page.admissions.applySubjectName') }}</Button>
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
              <Select
                v-else
                :id="`admission-subject-id-${index}`"
                :value="rule.subject_id || undefined"
                :options="rule.subject_kind === 'group' ? groupChoices : roleChoices"
                :disabled="busy"
                option-filter-prop="label"
                show-search
                @update:value="value => { rule.subject_id = typeof value === 'string' ? value : ''; }"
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
            @retry="instances.retry"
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
              <Select :id="`admission-role-${index}`" v-model:value="member.role_ids" :options="roleChoices" mode="multiple" :disabled="busy" option-filter-prop="label" show-search />
            </FormItem>
            <FormItem :label="t('page.admissions.group')" :html-for="`admission-group-${index}`">
              <Select :id="`admission-group-${index}`" v-model:value="member.group_ids" :options="groupChoices" mode="multiple" :disabled="busy" option-filter-prop="label" show-search />
            </FormItem>
            <Button class="justify-self-start" danger :disabled="busy" @click="draft.memberships.splice(index, 1)">{{ t('page.admissions.remove') }}</Button>
          </div>
          <Button :disabled="busy || draft.memberships.length === 100" @click="draft.memberships.push({ owner_domain: '', role_ids: [], group_ids: [] })">{{ t('page.admissions.addMember') }}</Button>
        </Card>
        <Space wrap>
          <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!dirty || pendingName || !valid || busy || !!comparison || write.error.value === 'conflict'">{{ t('page.common.save') }}</Button>
          <Button :disabled="busy" @click="reload">{{ t('page.common.refresh') }}</Button>
        </Space>
      </Form>
  </AdminPage>
</template>
