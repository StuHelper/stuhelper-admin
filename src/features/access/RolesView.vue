<script setup lang="ts">
import type { Effective, Grant, Role, Scope } from './api';

import type { UserMatch } from '#/features/information-query/api';

import { computed, getCurrentInstance, inject, onMounted, reactive, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Input, Modal, Select, Table, Tag } from 'ant-design-vue';

import { userFromJump } from '#/features/information-query/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { useAccountJump } from '#/shared/account-jump';
import { isDeniedCode } from '#/shared/api/errors';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { sessionKey, useHttp } from '#/shared/session';
import { loadCandidates, loadSchoolCandidates } from '#/shared/ui/admin-candidates';
import AdminCandidateSelect from '#/shared/ui/AdminCandidateSelect.vue';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { anyScope, useAccessAdmin } from './api';

const { t, te } = useI18n();
const errorText = useErrorText();
const api = useAccessAdmin();
const accountJump = useAccountJump();
const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;

const templates = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "access", "RolesView", "templates"], (signal) => api.templates(signal));
const http = useHttp();
const schoolChoices = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "access", "RolesView", "schoolChoices"], (signal) => loadSchoolCandidates(http, 'platform.authorization.manage', signal));
const groupChoices = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "access", "RolesView", "groupChoices"], (signal) => loadCandidates(http, 'group', '', '', signal, () => undefined));
const roleCapabilities = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "access", "RolesView", "roleCapabilities"], (signal) => api.roleCapabilities(signal));
const capabilityLabel = (value: string) => te(`roleCapabilities.${value.replaceAll('.', '_')}`) ? t(`roleCapabilities.${value.replaceAll('.', '_')}`) : t('roleCapabilities.unknown');
const capabilityOptions = computed(() => roleCapabilities.data.value?.map(value => ({ value, label: capabilityLabel(value) })) ?? []);
const platformAdmin = computed(() => session?.session.value?.administrator === true);
const templateName = (role: Role) => {
  const key = role.label_key && `page.access.roleTemplate.${role.label_key.split('.').at(-1)}`;
  return key && te(key) ? t(key) : role.name;
};

onMounted(() => {
  const jumped = accountJump.consume('roles');
  if (jumped) {
    selectedUser.value = userFromJump(jumped);
  }
  void templates.reload();
});

const creating = ref(false);
const roleForm = reactive({ name: '', capabilities: [] as string[] });
const createWrite = useMutation();
const created = shallowRef<Role>();
function startRole(template?: Role) {
  creating.value = true;
  created.value = undefined;
  createWrite.dismiss();
  Object.assign(roleForm, { name: template ? templateName(template) : '', capabilities: [...(template?.capabilities ?? [])] });
  if (roleCapabilities.status.value !== 'ready') void roleCapabilities.reload();
}
const roleReady = computed(() => Boolean(roleForm.name.trim()) && roleForm.capabilities.length > 0 && roleForm.capabilities.length <= 64 &&
  roleForm.capabilities.every(value => capabilityOptions.value.some(option => option.value === value)));
async function createRole() {
  if (!roleReady.value) return;
  const body = { role: { name: roleForm.name.trim(), capabilities: [...new Set(roleForm.capabilities)] } };
  const result = await createWrite.run('create-role', body, (value, key) => api.createRole(value, key));
  if (result) created.value = result;
}
async function retryRole() {
  const result = (await createWrite.retry()) as Role | undefined;
  if (result) created.value = result;
}

const selectedUser = shallowRef<UserMatch>();
const chosenScope = ref(0);
const lookupResult = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "access", "RolesView", "lookupResult"], async (signal) => {
  const target = selectedUser.value?.account;
  if (!target) return null;
  return { target, effective: await api.effective(target, signal) };
});
const effective = computed(() => lookupResult.data.value?.effective);
const grantScopes = computed(() => effective.value?.grant_scopes ?? []);
const requestedScope = computed(() => grantScopes.value[chosenScope.value]);
const scopeEquals = (left: Scope, right: Scope) => left.school === right.school && left.group === right.group && left.module === right.module;
const matchesForm = computed(() => lookupResult.data.value?.target === selectedUser.value?.account);
function lookup() {
  if (!selectedUser.value) return;
  grantSuccess.value = '';
  grantWrite.dismiss();
  chosenScope.value = 0;
  void lookupResult.reload();
}
const grantForm = reactive({ role: '' });
const grantWrite = useMutation();
const grantSuccess = ref('');
const grantReady = computed(() =>
  matchesForm.value && !!effective.value?.can_grant &&
  Boolean(grantForm.role && requestedScope.value),
);
async function grant() {
  const current = lookupResult.data.value;
  const scope = requestedScope.value;
  if (!current || !scope || !grantReady.value || busy.value || pending.value) return;
  grantSuccess.value = '';
  const { target } = current;
  const body = {
    role_id: grantForm.role, scope, expected_revision: current.effective.revision,
  };
  if (await grantWrite.run(`grant:${target}`, body, (value, key) => api.grant(target, value, key))) {
    await granted(t('page.access.granted'));
  }
}
async function granted(message: string) {
  if (!selectedUser.value) return;
  grantSuccess.value = message;
  grantForm.role = '';
  await lookupResult.reload();
}

const revoking = shallowRef<{ revision: Effective['revision']; role: Role; scope: Scope; target: string; }>();
const revokeWrite = useMutation();
function confirmRevoke(row: Grant) {
  const current = lookupResult.data.value;
  if (!current || !matchesForm.value || !row.can_revoke || busy.value || pending.value) return;
  revokeWrite.dismiss();
  revoking.value = { target: current.target, role: row.role, scope: row.scope, revision: current.effective.revision };
}
async function revoke() {
  const request = revoking.value;
  if (!request) return;
  const { target, role, scope, revision } = request;
  const body = { role_id: role.id, scope, expected_revision: revision };
  if (await revokeWrite.run(`revoke:${target}`, body, (value, key) => api.revoke(target, value, key))) await revoked();
}
async function retryRevoke() {
  if (await revokeWrite.retry()) await revoked();
}
async function revoked() {
  revoking.value = undefined;
  await granted(t('page.access.revoked'));
}
async function retryGrant() {
  if (await grantWrite.retry()) await granted(t('page.access.granted'));
}

const busy = computed(() => createWrite.busy.value || grantWrite.busy.value || revokeWrite.busy.value);
const pending = computed(() => createWrite.uncertain.value || grantWrite.uncertain.value || revokeWrite.uncertain.value);
useLeaveGuard(() => (pending.value ? t('page.common.leaveUncertain') : (busy.value || (creating.value && !created.value && roleForm.name.trim()) || grantForm.role ? t('page.common.leaveUnsaved') : '')));

function clearGrantData() {
  lookupResult.clear();
  revoking.value = undefined;
  grantForm.role = '';
  grantSuccess.value = '';
}

watch(() => session?.session.value?.profile.id, (id, previous) => {
  if (!previous || id === previous) return;
  clearGrantData();
  selectedUser.value = undefined;
  creating.value = false;
  created.value = undefined;
  templates.clear();
  schoolChoices.clear();
  groupChoices.clear();
  if (id) void templates.reload();
}, { flush: 'sync' });
watch([createWrite.error, grantWrite.error, revokeWrite.error], (codes) => {
  if (codes.some(code => isDeniedCode(code))) {
    clearGrantData();
    creating.value = false;
    created.value = undefined;
  }
}, { flush: 'sync' });
watch(selectedUser, (person) => {
  clearGrantData();
  if (person) lookup();
}, { flush: 'sync' });
const needsSchoolChoices = computed(() => [...grantScopes.value, ...(effective.value?.grants.map(grant => grant.scope) ?? [])].some(scope => scope.school !== '*'));
const needsGroupChoices = computed(() => [...grantScopes.value, ...(effective.value?.grants.map(grant => grant.scope) ?? [])].some(scope => scope.group !== '*'));
watch(needsSchoolChoices, needed => { if (needed) void schoolChoices.reload(); });
watch(needsGroupChoices, needed => { if (needed) void groupChoices.reload(); });
function scopeText(scope: Scope) {
  const school = schoolChoices.data.value?.items.find(item => item.value === scope.school)?.label;
  const group = groupChoices.data.value?.items.find(item => item.value === scope.group)?.label;
  const moduleKey = `page.audit.sources.${scope.module}`;
  return [
    scope.school !== '*' && (school || t('page.access.school')),
    scope.group !== '*' && (group || t('page.access.group')),
    scope.module !== '*' && (te(moduleKey) ? t(moduleKey) : t('page.access.module')),
  ].filter(Boolean).join(' · ');
}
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
        <UserSearch v-model="selectedUser" selector input-id="access-person" :disabled="busy || pending || !!revoking" />
        <LoadState v-if="lookupResult.status.value === 'loading'" class="mt-4" status="loading" />
        <Alert v-if="lookupResult.error.value" class="mt-4" type="error" show-icon role="alert" :message="errorText(lookupResult.error.value)" />
        <Alert v-if="grantSuccess" class="mt-4" show-icon type="success" :message="grantSuccess" />
        <Alert v-else-if="grantWrite.error.value && !effective" class="mt-4" show-icon type="error" :message="errorText(grantWrite.error.value)" />
        <template v-if="effective && matchesForm">
          <Alert v-if="effective.authorization_mode === 'platform_admin_all'" class="mt-4" type="info" show-icon :message="t('page.access.platformAdmin')" />
          <Table class="mt-4" :columns="grantColumns" :data-source="effective.grants" :pagination="false" :row-key="(row: Grant) => `${row.role.id}:${JSON.stringify(row.scope)}`" size="small" :scroll="{ x: 560 }" :locale="{ emptyText: t('page.access.noGrants') }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'role'"><b>{{ templateName(record.role as Role) }}</b></template>
              <template v-else-if="column.key === 'scope'"><Tag v-if="isAny(record.scope)">{{ t('page.access.everywhere') }}</Tag><span v-else>{{ scopeText(record.scope) }}</span></template>
              <template v-else-if="column.key === 'action' && record.can_revoke"><Button type="link" danger size="small" :disabled="busy || pending" @click="confirmRevoke(record as Grant)">{{ t('page.access.revoke') }}</Button></template>
            </template>
          </Table>
          <Form v-if="effective.can_grant" layout="vertical" class="mt-4 max-w-2xl" @submit.prevent="grant">
            <h3 class="mb-2 font-medium">{{ t('page.access.grantTitle') }}</h3>
            <FormItem :label="t('page.access.role')" required html-for="access-grant-role">
              <AdminCandidateSelect v-model="grantForm.role" input-id="access-grant-role" kind="role" :disabled="grantWrite.uncertain.value" />
            </FormItem>
            <FormItem v-if="grantScopes.length > 1" :label="t('page.access.scope')" html-for="access-grant-scope">
              <Select id="access-grant-scope" v-model:value="chosenScope" :options="grantScopes.map((scope, value) => ({ value, label: isAny(scope) ? t('page.access.everywhere') : scopeText(scope) }))" :disabled="grantWrite.uncertain.value" />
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
            <template v-if="column.key === 'name'"><b>{{ templateName(record as Role) }}</b></template>
            <template v-else-if="column.key === 'capabilities'"><Tag v-for="item in record.capabilities" :key="item" class="mb-1">{{ capabilityLabel(item) }}</Tag></template>
            <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="startRole(record as Role)">{{ t('page.access.useTemplate') }}</Button></template>
          </template>
        </Table>
      </Card>
    </div>

    <Drawer :open="creating" :width="560" :title="t('page.access.newRole')" :mask-closable="false" destroy-on-close @close="!createWrite.busy.value && !createWrite.uncertain.value && (creating = false)">
      <Descriptions v-if="created" :column="1" size="small" bordered class="mb-4">
        <DescriptionsItem :label="t('page.access.role')">{{ created.name }}</DescriptionsItem>
      </Descriptions>
      <Form v-else layout="vertical" @submit.prevent="createRole">
        <FormItem :label="t('page.access.roleName')" required html-for="access-role-name"><Input id="access-role-name" v-model:value="roleForm.name" :maxlength="128" :disabled="createWrite.uncertain.value" /></FormItem>
        <FormItem :label="t('page.access.capabilities')" required html-for="access-role-capabilities">
          <Select id="access-role-capabilities" v-model:value="roleForm.capabilities" mode="multiple" :virtual="false" option-filter-prop="label" :options="capabilityOptions" :disabled="createWrite.uncertain.value" @keydown.esc="stopExpandedSelectEscape" />
        </FormItem>
        <Button type="primary" html-type="submit" :loading="createWrite.busy.value" :disabled="!roleReady || createWrite.uncertain.value">{{ t('page.access.createRole') }}</Button>
      </Form>
      <MutationAlert class="mt-3" :busy="createWrite.busy.value" :error="createWrite.error.value" :uncertain="createWrite.uncertain.value" :success="created ? t('page.access.created') : ''" @retry="retryRole" />
    </Drawer>

    <Modal :open="!!revoking" :title="t('page.access.revokeTitle')" :footer="null" :mask-closable="false" @cancel="!revokeWrite.busy.value && !revokeWrite.uncertain.value && (revoking = undefined)">
      <template v-if="revoking">
        <p class="mb-2 break-all">{{ t('page.access.administrator') }} <bdi>{{ selectedUser?.nickname || selectedUser?.short_id || t('page.userSearch.selected') }}</bdi></p>
        <p class="mb-3">{{ templateName(revoking.role) }} · {{ isAny(revoking.scope) ? t('page.access.everywhere') : scopeText(revoking.scope) }}</p>
        <Form layout="vertical" @submit.prevent="revoke">
          <MutationAlert :busy="revokeWrite.busy.value" :error="revokeWrite.error.value" :uncertain="revokeWrite.uncertain.value" @retry="retryRevoke" />
          <div class="mt-3 flex gap-2">
            <Button danger type="primary" html-type="submit" :loading="revokeWrite.busy.value" :disabled="revokeWrite.uncertain.value">{{ t('page.access.confirmRevoke') }}</Button>
            <Button :disabled="revokeWrite.busy.value || revokeWrite.uncertain.value" @click="revoking = undefined">{{ t('page.common.cancel') }}</Button>
          </div>
        </Form>
      </template>
    </Modal>
  </AdminPage>
</template>
