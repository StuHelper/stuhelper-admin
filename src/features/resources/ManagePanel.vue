<script setup lang="ts">
import type { Grant, Resource, StateChange } from './api';

import type { UserMatch } from '#/features/information-query/api';

import { computed, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { useIntervalFn } from '@vueuse/core';
import { Alert, Button, DatePicker, Descriptions, DescriptionsItem, Divider, Form, FormItem, List, ListItem, Popconfirm, Select, Space, Tag } from 'ant-design-vue';

import PricePanel from '#/features/billing/PricePanel.vue';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { isDeniedCode } from '#/shared/api/errors';
import { useCapabilities } from '#/shared/capabilities';
import { useScopedQuery, useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useDateTimeInput, wallTimeFormat } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stateColor } from '#/shared/ui/state-color';
import { stopExpandedSelectEscape, useDatePickerEscape } from '#/shared/ui/popupEscape';

import { localName, useResourcesApi } from './api';
const _instanceId = useId();

/**
 * One managed resource: change its visibility and manage individual access
 * grants. Unlisting stops new access but keeps purchases; blocking stops all
 * downloads. Grants expire or are revoked one source at a time.
 */
const props = defineProps<{ id: string }>();
const emit = defineEmits<{ changed: []; pending: [busy: boolean] }>();
const { t, locale } = useI18n();
const { onOpenChange: onExpiryOpenChange, ...expiryKeys } = useDatePickerEscape();
const capabilities = useCapabilities();
const format = useFormat();
const { toInstant, invalid, zone } = useDateTimeInput();
const api = useResourcesApi();
const changing = useMutation();
const granting = useMutation();
const states: StateChange['state'][] = ['published', 'unlisted', 'blocked'];
const status = ref<StateChange['state']>();
const subject = shallowRef<UserMatch>();
const knownUsers = shallowRef<ReadonlyMap<string, UserMatch>>(new Map());
const expires = ref<string>();
const invalidExpiry = computed(() => invalid(expires.value));
const success = ref('');
const now = ref(Date.now());
useIntervalFn(() => { now.value = Date.now(); }, 1000);
let grantId = crypto.randomUUID();

const entry = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "resources", "ManagePanel", "entry", _instanceId], (signal) => api.item(props.id, signal));
const grants = useScopedInfiniteQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "resources", "ManagePanel", "grants", _instanceId], async (after, signal) => {
  const page = await api.grants(props.id, { after }, signal);
  return { items: page.items, next: page.next_cursor };
});
const resource = shallowRef<Resource>();
watch(
  () => entry.data.value,
  (value) => {
    resource.value = value;
    status.value = states.find(state => state === value?.state);
  },
);
const version = computed(() => resource.value?.current ?? resource.value?.proposal);
watch(
  () => props.id,
  () => {
    knownUsers.value = new Map();
    subject.value = undefined;
    void entry.reload();
    void grants.reload();
  },
  { immediate: true },
);
const pricing = ref(false);
const statusChanged = computed(() => Boolean(status.value && status.value !== resource.value?.state));
watch([changing.busy, changing.uncertain, granting.busy, granting.uncertain, statusChanged, subject, pricing], () => emit('pending', changing.busy.value || changing.uncertain.value || granting.busy.value || granting.uncertain.value || statusChanged.value || !!subject.value || pricing.value));
watch([grants.error, granting.error], (errors) => {
  if (errors.some(code => isDeniedCode(code))) {
    knownUsers.value = new Map();
    subject.value = undefined;
  }
});

async function change() {
  const current = resource.value;
  const state = status.value;
  if (!current || !state || !statusChanged.value) return;
  success.value = '';
  const result = await changing.run(`state:${current.id}`, { revision: current.revision, state }, (body, key) => api.changeState(current.id, body, key));
  if (result) changed(result);
}
async function retryChange() {
  const result = await changing.retry();
  // The retried request returns the resource after the original change.
  if (result) changed(result as Resource);
}
function changed(result: Resource) {
  resource.value = result;
  status.value = states.find(state => state === result.state);
  success.value = t('page.common.saved');
  emit('changed');
}

async function grant(existing?: Grant) {
  const user = subject.value;
  const key = existing?.subject_key ?? user?.account;
  if (!key) return;
  const id = existing?.id ?? grantId;
  if (!existing && invalidExpiry.value) return;
  const expiresAt = toInstant(expires.value);
  const body = existing ? { revision: existing.revision, subject_key: existing.subject_key, revoked: true } : { revision: 0, subject_key: key, revoked: false, ...(expiresAt ? { expires_at: expiresAt } : {}) };
  if (await granting.run(`grant:${id}`, body, (value, requestKey) => api.putGrant(props.id, id, value, requestKey))) granted(existing ? undefined : user);
}
async function retryGrant() {
  if (await granting.retry()) granted(subject.value);
}
function granted(user?: UserMatch) {
  if (user) knownUsers.value = new Map(knownUsers.value).set(user.account, user);
  grantId = crypto.randomUUID();
  subject.value = undefined;
  expires.value = undefined;
  void grants.reload();
}

function grantState(grant: Grant) {
  if (grant.revoked) return 'revoked';
  return grant.expires_at && Date.parse(grant.expires_at) <= now.value ? 'grantExpired' : 'active';
}
</script>

<template>
  <LoadState :status="entry.status.value" :error="entry.error.value" @retry="entry.reload">
    <div v-if="resource && version" class="flex flex-col gap-4">
      <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
        <DescriptionsItem :label="t('page.resources.title')" :span="2">{{ version.metadata.title }}</DescriptionsItem>
        <DescriptionsItem :label="t('page.resources.category')">{{ localName(version.category.names, locale) }}</DescriptionsItem>
        <DescriptionsItem :label="t('page.common.status')"><Tag :color="stateColor(resource.state)">{{ t(`page.resources.state.${resource.state}`) }}</Tag></DescriptionsItem>
        <DescriptionsItem :label="t('page.resources.access')">{{ t(`page.resources.accessLevel.${version.metadata.access}`) }}</DescriptionsItem>
        <DescriptionsItem :label="t('page.resources.origin')">{{ t(`page.resources.originKind.${version.metadata.origin.kind}`) }}</DescriptionsItem>
        <DescriptionsItem v-if="version.file" :label="t('page.resources.file')" :span="2">{{ version.file.filename }} · {{ format.bytes(version.file.size) }}</DescriptionsItem>
        <DescriptionsItem v-if="resource.proposal" :label="t('page.resources.proposal')" :span="2"><Tag color="orange">{{ t(`page.resources.versionState.${resource.proposal.state}`) }}</Tag></DescriptionsItem>
      </Descriptions>

      <Divider orientation="left">{{ t('page.resources.stateChange') }}</Divider>
      <Alert type="info" show-icon :message="t('page.resources.stateHint')" />
      <Form layout="vertical" @submit.prevent="change">
        <FormItem :label="t('page.resources.targetState')" html-for="managepanel-field-1">
          <Select id="managepanel-field-1" v-model:value="status" :disabled="changing.busy.value || changing.uncertain.value" :options="states.map((value) => ({ value, label: t(`page.resources.state.${value}`) }))" @keydown.esc="stopExpandedSelectEscape" />
        </FormItem>
        <MutationAlert :busy="changing.busy.value" :error="changing.error.value" :uncertain="changing.uncertain.value" :success="success" @retry="retryChange" />
        <Button class="mt-3" type="primary" html-type="submit" :loading="changing.busy.value" :disabled="changing.uncertain.value || !statusChanged">{{ t('page.resources.applyState') }}</Button>
      </Form>

      <Divider v-if="capabilities.has('billing.resource-price')" orientation="left">{{ t('page.resources.price.title') }}</Divider>
      <PricePanel v-if="capabilities.has('billing.resource-price')" :resource-id="resource.id" @pending="pricing = $event" />

      <Divider orientation="left">{{ t('page.resources.grants') }}</Divider>
      <LoadState v-if="grants.items.value.length === 0" :status="grants.status.value" :error="grants.error.value" :empty="true" :empty-text="t('page.resources.noGrants')" @retry="grants.reload" />
      <List v-else size="small" bordered :data-source="grants.items.value">
        <template #renderItem="{ item }">
          <ListItem>
            <div class="flex min-w-0 flex-col">
              <span class="break-all">{{ item.subject_label || knownUsers.get(item.subject_key)?.nickname || item.subject_short_id || knownUsers.get(item.subject_key)?.short_id || t('page.common.notProvided') }}</span>
              <span class="text-muted-foreground text-xs">{{ item.expires_at ? t('page.resources.expiresAt', { time: format.dateTime(item.expires_at) }) : t('page.resources.noExpiry') }}</span>
            </div>
            <template #actions>
              <Tag :color="grantState(item) === 'active' ? 'green' : 'default'">{{ t(`page.resources.${grantState(item)}`) }}</Tag>
              <Popconfirm v-if="!item.revoked" :title="t('page.resources.revokeConfirm')" @confirm="grant(item)">
                <Button size="small" danger :disabled="granting.busy.value || granting.uncertain.value">{{ t('page.resources.revoke') }}</Button>
              </Popconfirm>
            </template>
          </ListItem>
        </template>
      </List>
      <LoadState v-if="grants.items.value.length && grants.error.value" status="error" :error="grants.error.value" @retry="grants.retry" />
          <Button v-if="grants.next.value" size="small" @click="grants.loadMore">{{ t('page.common.loadMore') }}</Button>
      <Form layout="vertical" @submit.prevent="grant()">
        <FormItem :label="t('page.userSearch.query')" required html-for="managepanel-field-3">
          <UserSearch v-model="subject" selector input-id="managepanel-field-3" :label="t('page.userSearch.query')" :disabled="granting.busy.value || granting.uncertain.value" />
        </FormItem>
        <FormItem v-bind="expiryKeys" :label="t('page.resources.expiry')" :extra="t('page.common.timeZoneInput', { zone })" html-for="managepanel-field-4">
          <DatePicker id="managepanel-field-4" v-model:value="expires" show-time :value-format="wallTimeFormat" :disabled="granting.busy.value || granting.uncertain.value" @open-change="onExpiryOpenChange" />
        </FormItem>
        <Alert v-if="invalidExpiry" type="warning" show-icon :message="t('page.common.invalidWallTime', { zone })" />
        <MutationAlert :busy="granting.busy.value" :error="granting.error.value" :uncertain="granting.uncertain.value" @retry="retryGrant" />
        <Space class="mt-3">
          <Button type="primary" html-type="submit" :loading="granting.busy.value" :disabled="invalidExpiry || granting.uncertain.value || !subject">{{ t('page.resources.grant') }}</Button>
        </Space>
      </Form>
    </div>
  </LoadState>
</template>
