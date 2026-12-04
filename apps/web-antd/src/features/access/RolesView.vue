<script setup lang="ts">
import type { Effective, Grant, Role, Scope } from './api';

import { computed, getCurrentInstance, inject, onMounted, reactive, ref, shallowRef, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Input, Modal, Select, Table, Tag, Textarea } from 'ant-design-vue';

import { parseAccountIdentifier, useAccountJump } from '#/shared/account-jump';
import { isDeniedCode } from '#/shared/api/errors';
import { useAsync, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { sessionKey } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { anyScope, useAccessAdmin } from './api';

/**
 * Role definitions and grants. Templates are starting points and grant nothing by
 * themselves. A grant gives one administrator a role within a school, group and
 * module scope; platform administrators already hold every capability. Nobody can
 * grant themselves more, and every change needs a reason and is recorded.
 */
const { t, te } = useI18n();
const errorText = useErrorText();
const api = useAccessAdmin();
const accountJump = useAccountJump();
const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;

const templates = useAsync((signal) => api.templates(signal));
const prefilled = ref(false);
const platformAdmin = computed(() => session?.session.value?.administrator === true);
const templateName = (role: Role) => {
  const key = role.label_key && `page.access.roleTemplate.${role.label_key.split('.').at(-1)}`;
  return key && te(key) ? t(key) : role.name;
};

onMounted(() => {
  const jumped = accountJump.consume('roles');
  if (jumped) {
    subject.value = jumped.principalKey;
    prefilled.value = true;
  }
  void templates.reload();
});

// Creating a role: start from a template or from scratch; the ID cannot be reused.
const creating = ref(false);
const roleForm = reactive({ id: '', name: '', capabilities: [] as string[], reason: '' });
const createWrite = useMutation();
const created = shallowRef<Role>();
function startRole(template?: Role) {
  creating.value = true;
  created.value = undefined;
  createWrite.dismiss();
  Object.assign(roleForm, { id: template ? `${template.id}.custom` : '', name: template ? templateName(template) : '', capabilities: [...(template?.capabilities ?? [])], reason: '' });
}
const idPattern = /^[a-z][\d._a-z-]*$/;
const roleReady = computed(() => idPattern.test(roleForm.id) && !!roleForm.name.trim() && roleForm.capabilities.length > 0 && roleForm.capabilities.length <= 64 && roleForm.capabilities.every((item) => item.length <= 128 && /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9_-]*)+$/.test(item)) && !!roleForm.reason.trim());
async function createRole() {
  if (!roleReady.value) return;
  const body = { role: { id: roleForm.id, name: roleForm.name.trim(), capabilities: [...new Set(roleForm.capabilities)] }, reason: roleForm.reason.trim() };
  const result = await createWrite.run(`role:${body.role.id}`, body, (value, key) => api.createRole(value, key));
  if (result) created.value = result;
}
async function retryRole() {
  const result = (await createWrite.retry()) as Role | undefined;
  if (result) created.value = result;
}

// The applied scope is both the read scope and the target scope for a new grant.
const subject = ref('');
const requestedScope = reactive<Scope>({ ...anyScope });
const account = computed(() => parseAccountIdentifier(subject.value));
const query = computed(() => ({
  target: account.value.principalKey,
  scope: {
    school: requestedScope.school.trim() || anyScope.school,
    group: requestedScope.group.trim() || anyScope.group,
    module: requestedScope.module.trim() || anyScope.module,
  },
}));
const applied = shallowRef<{ scope: Scope; target: string; }>();
const lookupResult = useAsync(async (signal) => {
  const request = applied.value;
  if (!request) return;
  const effective = await api.effective(request.target, request.scope, signal);
  return { ...request, effective };
});
const effective = computed(() => lookupResult.data.value?.effective);
const scopeEquals = (left: Scope, right: Scope) => left.school === right.school && left.group === right.group && left.module === right.module;
const matchesForm = computed(() => {
  const current = lookupResult.data.value;
  return current?.target === query.value.target &&
    scopeEquals(current.scope, query.value.scope);
});
function lookup() {
  if (!account.value.issuer || busy.value || pending.value || revoking.value) return;
  prefilled.value = false;
  grantSuccess.value = '';
  grantForm.reason = '';
  grantWrite.dismiss();
  applied.value = query.value;
  void lookupResult.reload();
}

const grantForm = reactive({ role: '', reason: '' });
const grantWrite = useMutation();
const grantSuccess = ref('');
const grantReady = computed(() =>
  matchesForm.value && !!effective.value?.can_grant &&
  idPattern.test(grantForm.role) && !!grantForm.reason.trim(),
);
async function grant() {
  const current = lookupResult.data.value;
  if (!current || !grantReady.value || busy.value || pending.value) return;
  grantSuccess.value = '';
  const { target, scope } = current;
  const body = {
    role_id: grantForm.role, scope, expected_revision: current.effective.revision, reason: grantForm.reason.trim(),
  };
  if (await grantWrite.run(`grant:${target}`, body, (value, key) => api.grant(target, value, key))) {
    await granted(t('page.access.granted'));
  }
}
async function granted(message: string) {
  if (!applied.value) return;
  grantSuccess.value = message;
  grantForm.reason = '';
  await lookupResult.reload();
}

const revoking = shallowRef<{ revision: Effective['revision']; role: Role; scope: Scope; target: string; }>();
const revokeReason = ref('');
const revokeWrite = useMutation();
function confirmRevoke(row: Grant) {
  const current = lookupResult.data.value;
  if (!current || !matchesForm.value || !row.can_revoke || busy.value || pending.value) return;
  revokeReason.value = '';
  revokeWrite.dismiss();
  revoking.value = { target: current.target, role: row.role, scope: row.scope, revision: current.effective.revision };
}
async function revoke() {
  const request = revoking.value;
  if (!request || !revokeReason.value.trim()) return;
  const { target, role, scope, revision } = request;
  const body = { role_id: role.id, scope, expected_revision: revision, reason: revokeReason.value.trim() };
  if (await revokeWrite.run(`revoke:${target}`, body, (value, key) => api.revoke(target, value, key))) await revoked();
}
async function retryRevoke() {
  if (await revokeWrite.retry()) await revoked();
}
async function revoked() {
  revoking.value = undefined;
  revokeReason.value = '';
  await granted(t('page.access.revoked'));
}
async function retryGrant() {
  if (await grantWrite.retry()) await granted(t('page.access.granted'));
}

const busy = computed(() => createWrite.busy.value || grantWrite.busy.value || revokeWrite.busy.value);
const pending = computed(() => createWrite.uncertain.value || grantWrite.uncertain.value || revokeWrite.uncertain.value);
useLeaveGuard(() => (pending.value ? t('page.common.leaveUncertain') : (busy.value || (creating.value && roleForm.reason.trim()) || grantForm.reason.trim() ? t('page.common.leaveUnsaved') : '')));

function clearGrantData() {
  applied.value = undefined;
  lookupResult.clear();
  revoking.value = undefined;
  revokeReason.value = '';
  grantForm.reason = '';
  grantSuccess.value = '';
}

watch(() => session?.session.value?.profile.id, (id, previous) => {
  if (!previous || id === previous) return;
  clearGrantData();
  subject.value = '';
  creating.value = false;
  created.value = undefined;
  templates.clear();
  if (id) void templates.reload();
}, { flush: 'sync' });
watch([createWrite.error, grantWrite.error, revokeWrite.error], (codes) => {
  if (codes.some(code => isDeniedCode(code))) {
    clearGrantData();
    creating.value = false;
    created.value = undefined;
  }
}, { flush: 'sync' });
const scopeText = (scope: Scope) => [`${t('page.access.school')}: ${scope.school}`, `${t('page.access.group')}: ${scope.group}`, `${t('page.access.module')}: ${scope.module}`].join(' · ');
const isAny = (scope: Scope) => scopeEquals(scope, anyScope);
const templateColumns = computed(() => [
  { key: 'name', title: t('page.access.role') },
  { key: 'capabilities', title: t('page.access.capabilities') },
  ...(platformAdmin.value ? [{ key: 'action', title: t('page.common.operation') }] : []),
]);
const grantColumns = computed(() => [
  { key: 'role', title: t('page.access.role') },
  { key: 'scope', title: t('page.access.scope') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <AdminPage :title="t('page.access.title')" :description="t('page.access.intro')">
    <div class="flex flex-col gap-4">
      <Card :bordered="false" :title="t('page.access.administrator')">
        <Alert v-if="prefilled" class="mb-4" type="info" show-icon closable :message="t('page.accountJump.prefilledHint')" @close="prefilled = false" />
        <Form layout="vertical" class="max-w-2xl" @submit.prevent="lookup()">
          <FormItem :label="t('page.access.subject')" :extra="t('page.access.subjectHint', { separator: '|' })" html-for="access-subject">
            <Input id="access-subject" v-model:value="subject" :maxlength="2048" :disabled="busy || pending || !!revoking" autocomplete="off" />
          </FormItem>
          <div class="grid gap-3 sm:grid-cols-3">
            <FormItem :label="t('page.access.school')" html-for="access-school"><Input id="access-school" v-model:value="requestedScope.school" :maxlength="128" :disabled="busy || pending || !!revoking" /></FormItem>
            <FormItem :label="t('page.access.group')" html-for="access-group"><Input id="access-group" v-model:value="requestedScope.group" :maxlength="128" :disabled="busy || pending || !!revoking" /></FormItem>
            <FormItem :label="t('page.access.module')" html-for="access-module"><Input id="access-module" v-model:value="requestedScope.module" :maxlength="128" :disabled="busy || pending || !!revoking" /></FormItem>
          </div>
          <p class="text-muted-foreground mb-3 text-sm">{{ t('page.access.scopeHint') }}</p>
          <Button type="primary" html-type="submit" :loading="lookupResult.status.value === 'loading'" :disabled="!account.issuer || busy || pending || !!revoking">{{ t('page.common.search') }}</Button>
        </Form>
        <Alert v-if="lookupResult.error.value" class="mt-4" type="error" show-icon role="alert" :message="errorText(lookupResult.error.value)" />
        <Alert v-if="grantSuccess" class="mt-4" show-icon type="success" :message="grantSuccess" />
        <Alert v-else-if="grantWrite.error.value && !effective" class="mt-4" show-icon type="error" :message="errorText(grantWrite.error.value)" />
        <template v-if="effective && matchesForm">
          <Alert v-if="effective.authorization_mode === 'platform_admin_all'" class="mt-4" type="info" show-icon :message="t('page.access.platformAdmin')" />
          <Table class="mt-4" :columns="grantColumns" :data-source="effective.grants" :pagination="false" :row-key="(row: Grant) => `${row.role.id}:${JSON.stringify(row.scope)}`" size="small" :scroll="{ x: 560 }" :locale="{ emptyText: t('page.access.noGrants') }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'role'"><b>{{ templateName(record.role as Role) }}</b> <code class="text-xs">{{ record.role.id }}</code></template>
              <template v-else-if="column.key === 'scope'"><Tag v-if="isAny(record.scope)">{{ t('page.access.everywhere') }}</Tag><span v-else>{{ scopeText(record.scope) }}</span></template>
              <template v-else-if="column.key === 'action' && record.can_revoke"><Button type="link" danger size="small" :disabled="busy || pending" @click="confirmRevoke(record as Grant)">{{ t('page.access.revoke') }}</Button></template>
            </template>
          </Table>
          <Form v-if="effective.can_grant" layout="vertical" class="mt-4 max-w-2xl" @submit.prevent="grant">
            <h3 class="mb-2 font-medium">{{ t('page.access.grantTitle') }}</h3>
            <FormItem :label="t('page.access.roleId')" required :extra="t('page.access.roleIdHint')" html-for="access-grant-role">
              <Input id="access-grant-role" v-model:value="grantForm.role" :maxlength="128" :disabled="grantWrite.uncertain.value" autocomplete="off" />
            </FormItem>
            <FormItem :label="t('page.common.reason')" required html-for="access-grant-reason">
              <Textarea id="access-grant-reason" v-model:value="grantForm.reason" :rows="2" :maxlength="512" :disabled="grantWrite.uncertain.value" />
            </FormItem>
            <MutationAlert :busy="grantWrite.busy.value" :error="grantWrite.error.value" :uncertain="grantWrite.uncertain.value" @retry="retryGrant" />
            <Button class="mt-3" type="primary" html-type="submit" :loading="grantWrite.busy.value" :disabled="!grantReady || grantWrite.uncertain.value">{{ t('page.access.grant') }}</Button>
          </Form>
        </template>
      </Card>

      <Card :bordered="false" :title="t('page.access.templates')">
        <template v-if="platformAdmin" #extra><Button @click="startRole()">{{ t('page.access.newRole') }}</Button></template>
        <p class="text-muted-foreground mb-3 text-sm">{{ t('page.access.templatesHint') }}</p>
        <LoadState v-if="templates.status.value !== 'ready'" :status="templates.status.value" :error="templates.error.value" @retry="templates.reload" />
        <Table v-else :columns="templateColumns" :data-source="templates.data.value" :pagination="false" row-key="id" size="small" :scroll="{ x: 560 }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'name'"><b>{{ templateName(record as Role) }}</b><div><code class="text-xs">{{ record.id }}</code></div></template>
            <template v-else-if="column.key === 'capabilities'"><Tag v-for="item in record.capabilities" :key="item" class="mb-1"><code>{{ item }}</code></Tag></template>
            <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="startRole(record as Role)">{{ t('page.access.useTemplate') }}</Button></template>
          </template>
        </Table>
      </Card>
    </div>

    <Drawer :open="creating" :width="560" :title="t('page.access.newRole')" :mask-closable="false" destroy-on-close @close="!createWrite.busy.value && !createWrite.uncertain.value && (creating = false)">
      <Descriptions v-if="created" :column="1" size="small" bordered class="mb-4">
        <DescriptionsItem :label="t('page.access.roleId')"><code>{{ created.id }}</code></DescriptionsItem>
        <DescriptionsItem :label="t('page.access.role')">{{ created.name }}</DescriptionsItem>
      </Descriptions>
      <Form v-else layout="vertical" @submit.prevent="createRole">
        <FormItem :label="t('page.access.roleId')" required :extra="t('page.access.newRoleIdHint')" html-for="access-role-id"><Input id="access-role-id" v-model:value="roleForm.id" :maxlength="128" :disabled="createWrite.uncertain.value" autocomplete="off" /></FormItem>
        <FormItem :label="t('page.access.roleName')" required html-for="access-role-name"><Input id="access-role-name" v-model:value="roleForm.name" :maxlength="128" :disabled="createWrite.uncertain.value" /></FormItem>
        <FormItem :label="t('page.access.capabilities')" required :extra="t('page.access.capabilitiesHint')" html-for="access-role-capabilities">
          <Select id="access-role-capabilities" v-model:value="roleForm.capabilities" mode="tags" :token-separators="[',', ' ']" :disabled="createWrite.uncertain.value" />
        </FormItem>
        <FormItem :label="t('page.common.reason')" required html-for="access-role-reason"><Textarea id="access-role-reason" v-model:value="roleForm.reason" :rows="2" :maxlength="512" :disabled="createWrite.uncertain.value" /></FormItem>
        <Button type="primary" html-type="submit" :loading="createWrite.busy.value" :disabled="!roleReady || createWrite.uncertain.value">{{ t('page.access.createRole') }}</Button>
      </Form>
      <MutationAlert class="mt-3" :busy="createWrite.busy.value" :error="createWrite.error.value" :uncertain="createWrite.uncertain.value" :success="created ? t('page.access.created') : ''" @retry="retryRole" />
    </Drawer>

    <Modal :open="!!revoking" :title="t('page.access.revokeTitle')" :footer="null" :mask-closable="false" @cancel="!revokeWrite.busy.value && !revokeWrite.uncertain.value && (revoking = undefined)">
      <template v-if="revoking">
        <p class="mb-2 break-all">{{ t('page.access.subject') }} <bdi>{{ revoking.target }}</bdi></p>
        <p class="mb-3">{{ templateName(revoking.role) }} · {{ isAny(revoking.scope) ? t('page.access.everywhere') : scopeText(revoking.scope) }}</p>
        <Form layout="vertical" @submit.prevent="revoke">
          <FormItem :label="t('page.common.reason')" required html-for="access-revoke-reason"><Textarea id="access-revoke-reason" v-model:value="revokeReason" :rows="2" :maxlength="512" :disabled="revokeWrite.uncertain.value" /></FormItem>
          <MutationAlert :busy="revokeWrite.busy.value" :error="revokeWrite.error.value" :uncertain="revokeWrite.uncertain.value" @retry="retryRevoke" />
          <div class="mt-3 flex gap-2">
            <Button danger type="primary" html-type="submit" :loading="revokeWrite.busy.value" :disabled="!revokeReason.trim() || revokeWrite.uncertain.value">{{ t('page.access.confirmRevoke') }}</Button>
            <Button :disabled="revokeWrite.busy.value || revokeWrite.uncertain.value" @click="revoking = undefined">{{ t('page.common.cancel') }}</Button>
          </div>
        </Form>
      </template>
    </Modal>
  </AdminPage>
</template>
