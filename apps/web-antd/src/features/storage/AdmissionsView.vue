<script setup lang="ts">
import type { components } from '#/api/storage.gen';

import { computed, onMounted, ref, shallowRef } from 'vue';

import { useI18n } from '@vben/locales';

import { Button, Card, Form, FormItem, Input, Select, Space } from 'ant-design-vue';

import { schemaOf } from '#/shared/api/schema';
import { useAsync, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import contract from '../../../../../contracts/storage.openapi.json';

type Policy = components['schemas']['ContributionAdmissionPolicy'];
const endpoint = '/api/v1/storage/contribution-admission-policy';
const parser = schemaOf<Policy>(contract.components.schemas, 'ContributionAdmissionPolicy');
const id = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
const ownerId = /^owner:[a-f0-9]{64}$/;
const { t } = useI18n();
const format = useFormat();
const http = useHttp();
const draft = ref<Policy>();
const baseline = shallowRef<Policy>();
const latest = shallowRef<Policy>();
const saved = ref(false);
const policy = useAsync((signal) => http.json(endpoint, parser, { signal }), { onDenied: clearSensitive });
const write = useMutation({ onDenied: clearSensitive });
const busy = computed(() => write.busy.value || write.uncertain.value || policy.status.value === 'loading');
const dirty = computed(() => !!draft.value && JSON.stringify(draft.value) !== JSON.stringify(baseline.value));
const comparison = computed(() => latest.value?.revision === baseline.value?.revision ? undefined : latest.value);
const kinds = computed(() => (['contributor', 'role', 'group'] as const).map(value => ({ value, label: t(`page.admissions.${value}`) })));
const levels = computed(() => [
  { value: 'public', label: t('page.admissions.public') },
  { value: 'quarantine', label: t('page.admissions.quarantine') },
  { value: 'restricted', label: t('page.admissions.restricted') },
]);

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
  draft.value = undefined;
  baseline.value = undefined;
  latest.value = undefined;
  saved.value = false;
}

onMounted(reload);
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
      <Form v-if="draft" layout="vertical" class="flex flex-col gap-4" @submit.prevent="save">
        <MutationAlert :busy="write.busy.value" :uncertain="write.uncertain.value" :error="write.error.value" :success="saved ? t('page.common.saved') : undefined" @retry="retry" />
        <Card v-if="comparison" :title="t('page.admissions.currentRevision', { value: format.number(comparison.revision) })">
          <p>{{ t('page.admissions.compareDraft') }}</p>
          <dl class="my-3 grid gap-2">
            <dt class="font-medium">{{ t('page.admissions.rules') }}</dt>
            <dd v-for="(rule, index) in comparison.rules" :key="index" class="break-all">
              {{ t(`page.admissions.${rule.subject_kind}`) }} · <bdi>{{ rule.subject_id }}</bdi>
              <template v-if="rule.instance_id"> · <bdi>{{ rule.instance_id }}</bdi></template>
              · {{ rule.levels.map(level => levels.find(option => option.value === level)?.label ?? level).join(' · ') }}
            </dd>
            <dt class="font-medium">{{ t('page.admissions.memberships') }}</dt>
            <dd v-for="member in comparison.memberships" :key="member.owner_domain" class="break-all">
              <bdi>{{ member.owner_domain }}</bdi>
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
              <Select :id="`admission-subject-${index}`" v-model:value="rule.subject_kind" :options="kinds" :disabled="busy" />
            </FormItem>
            <FormItem :label="t('page.admissions.subjectId')" :html-for="`admission-subject-id-${index}`">
              <Input :id="`admission-subject-id-${index}`" v-model:value="rule.subject_id" :maxlength="128" :disabled="busy" />
            </FormItem>
            <FormItem :label="t('page.admissions.instance')" :html-for="`admission-instance-${index}`">
              <Input :id="`admission-instance-${index}`" v-model:value="rule.instance_id" :maxlength="128" :disabled="busy" />
            </FormItem>
            <FormItem :label="t('page.admissions.levels')" :html-for="`admission-levels-${index}`">
              <Select :id="`admission-levels-${index}`" v-model:value="rule.levels" mode="tags" :options="levels" :disabled="busy" />
            </FormItem>
            <Button class="justify-self-start" danger :disabled="busy" @click="draft.rules.splice(index, 1)">{{ t('page.admissions.remove') }}</Button>
          </div>
          <Button :disabled="busy || draft.rules.length === 100" @click="draft.rules.push({ subject_kind: 'contributor', subject_id: '', levels: ['public'] })">{{ t('page.admissions.addRule') }}</Button>
        </Card>
        <Card :title="t('page.admissions.memberships')">
          <div v-for="(member, index) in draft.memberships" :key="index" class="mb-4 grid gap-2 rounded border p-3 md:grid-cols-3">
            <FormItem :label="t('page.admissions.contributor')" :html-for="`admission-member-${index}`">
              <Input :id="`admission-member-${index}`" v-model:value="member.owner_domain" :maxlength="70" :disabled="busy" />
            </FormItem>
            <FormItem :label="t('page.admissions.role')" :html-for="`admission-role-${index}`">
              <Select :id="`admission-role-${index}`" v-model:value="member.role_ids" mode="tags" :disabled="busy" />
            </FormItem>
            <FormItem :label="t('page.admissions.group')" :html-for="`admission-group-${index}`">
              <Select :id="`admission-group-${index}`" v-model:value="member.group_ids" mode="tags" :disabled="busy" />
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
