<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Application, Policy, ReviewInput, Scope } from './api';

import { computed, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, CheckboxGroup, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Radio, RadioGroup, Segmented, Table, Tag } from 'ant-design-vue';

import { ApiError } from '#/shared/api/errors';
import { useScopedQuery, useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { policyLimits, scopes, useOpenPlatformAdmin } from './api';

/**
 * Review developer applications. Approval names the scopes and limits that
 * apply; users still consent scope by scope. Suspending revokes existing user
 * grants, and approving again does not restore them.
 */
type Filter = 'all' | Application['state'];
const { t } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const api = useOpenPlatformAdmin();
const session = useSession();
const filter = useEnumRouteQuery<Filter>(
  'state',
  ['pending', 'all', 'changes_requested', 'active', 'suspended'] as const,
  'pending',
);
const apps = useScopedInfiniteQuery<Application>((s) => [s.principalId ?? 'anon', 'actor', "open-platform", "AppsView", "apps"], (after, signal) => api.apps(after, signal, filter.value === 'all' ? undefined : filter.value));
const rows = apps.items;
const reloadApps = apps.reload;
onMounted(reloadApps);
watch(filter, reloadApps, { flush: 'sync' });

const stateColor: Record<Application['state'], string> = { pending: 'blue', changes_requested: 'orange', active: 'green', suspended: 'red' };

const selected = shallowRef<Application>();
const defaultPolicy: Policy = { grant_seconds: 180 * 86_400, token_seconds: 3600, daily_quota: 1000 };
const form = reactive({
  decision: 'approve' as ReviewInput['decision'],
  scopes: [] as Scope[],
  grantSeconds: undefined as number | undefined,
  tokenSeconds: undefined as number | undefined,
  dailyQuota: undefined as number | undefined,
});
const baseline = ref('');
const comparing = ref(false);
const review = useMutation({ onDenied: clearSensitive });
const comparison = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "open-platform", "AppsView", "comparison"], async (signal) => {
  const app = selected.value;
  if (!app) throw new ApiError('not_found');
  return api.app(app.id, signal);
}, { onDenied: clearSensitive });
const success = ref('');

function clearSensitive() {
  selected.value = undefined;
  comparing.value = false;
  apps.clear();
  comparison.clear();
}

watch(session.state, (state, prev) => {
  if (prev === 'member' && state === 'guest') clearSensitive();
}, { flush: 'sync' });

watch(apps.error, (code) => {
  if (code === 'forbidden' || code === 'unauthenticated') {
    selected.value = undefined;
    comparing.value = false;
    comparison.clear();
  }
});

const dirty = computed(() => !!selected.value && JSON.stringify(form) !== baseline.value);
const inRange = (value: number | undefined, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
const policy = computed<Policy | undefined>(() => {
  const { grantSeconds, tokenSeconds, dailyQuota } = form;
  if (!inRange(grantSeconds, 60, policyLimits.grantSeconds) ||
      !inRange(tokenSeconds, 60, Math.min(grantSeconds, policyLimits.tokenSeconds)) ||
      !inRange(dailyQuota, 1, policyLimits.dailyQuota)) return;
  return { grant_seconds: grantSeconds, token_seconds: tokenSeconds, daily_quota: dailyQuota };
});
const decisions = computed<ReviewInput['decision'][]>(() => {
  if (selected.value?.state === 'active') return ['approve', 'suspend'];
  if (selected.value?.state === 'suspended') return ['approve'];
  return ['approve', 'changes_requested', 'suspend'];
});
const valid = computed(() => decisions.value.includes(form.decision) &&
  (form.decision !== 'approve' || (form.scopes.length > 0 && !!policy.value)));
useLeaveGuard(() => {
  if (review.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || review.busy.value ? t('page.common.leaveUnsaved') : '';
});

function appFormState(app: Application) {
  const approved = app.approved_scopes.length > 0 ? app.approved_scopes : app.requested_scopes;
  const currentPolicy = app.approved_scopes.length === 0 && app.policy.grant_seconds === 0 ? defaultPolicy : app.policy;
  return {
    decision: 'approve' as ReviewInput['decision'],
    scopes: approved.filter((scope) => app.requested_scopes.includes(scope)),
    grantSeconds: currentPolicy.grant_seconds,
    tokenSeconds: currentPolicy.token_seconds,
    dailyQuota: currentPolicy.daily_quota,
  };
}

function open(app: Application) {
  if (review.busy.value || review.uncertain.value) return;
  if (selected.value && dirty.value && !window.confirm(t('page.common.leaveUnsaved'))) return;
  comparison.clear();
  selected.value = app;
  comparing.value = false;
  success.value = '';
  review.dismiss();
  // Start from what was approved before; a first review starts from the request.
  Object.assign(form, appFormState(app));
  baseline.value = JSON.stringify(form);
}
function close() {
  if (review.busy.value || review.uncertain.value || (dirty.value && !window.confirm(t('page.common.leaveUnsaved')))) return;
  comparison.clear();
  selected.value = undefined;
}
async function submit() {
  const app = selected.value;
  if (!app || !valid.value || comparison.status.value === 'loading' || review.error.value === 'conflict') return;
  const body: ReviewInput = {
    revision: app.revision,
    decision: form.decision,
    approved_scopes: form.decision === 'approve' ? scopes.filter((scope) => form.scopes.includes(scope)) : [],
    ...(form.decision === 'approve' ? { policy: policy.value } : {}),
  };
  const result = await review.run(`review:${app.id}:${app.revision}`, body, (value, key) => api.review(app.id, value, key));
  if (result && selected.value === app) reviewed(result);
}
async function retry() {
  const app = selected.value;
  const result = await review.retry();
  if (result && selected.value === app) reviewed(result as Application);
}
function reviewed(app: Application) {
  selected.value = app;
  comparing.value = false;
  baseline.value = JSON.stringify(form);
  success.value = t(`page.openPlatform.reviewed.${app.state}`);
  void reloadApps();
}
watch(comparison.data, (current) => {
  if (!current) return;
  selected.value = current;
  baseline.value = JSON.stringify(appFormState(current));
  review.dismiss();
  comparing.value = true;
});
const savedAppSummary = computed(() => {
  const app = selected.value;
  if (!app) return '';
  const approvedText = app.approved_scopes.map((scope) => t(`page.openPlatform.scopes.${scope}`)).join(', ');
  return [
    t(`page.openPlatform.state.${app.state}`),
    approvedText,
    `${t('page.openPlatform.grantSeconds')} ${format.value.number(app.policy.grant_seconds)}`,
    `${t('page.openPlatform.tokenSeconds')} ${format.value.number(app.policy.token_seconds)}`,
    `${t('page.openPlatform.dailyQuota')} ${format.value.number(app.policy.daily_quota)}`,
  ]
    .filter(Boolean)
    .join(' · ');
});
const columns = computed(() => [
  { key: 'name', title: t('page.openPlatform.name') },
  { key: 'type', title: t('page.openPlatform.clientType') },
  { key: 'scopes', title: t('page.openPlatform.requested') },
  { key: 'state', title: t('page.common.status') },
  { key: 'created', title: t('page.common.createdAt') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <AdminPage :title="t('page.openPlatform.title')" :description="t('page.openPlatform.intro')">
    <Card :bordered="false">
      <template #extra><RouterLink :to="{ name: 'OpenPlatformOverdue' }">{{ t('page.openPlatform.overdue.title') }}</RouterLink></template>
      <Segmented
        v-model:value="filter"
        class="mb-4"
        :options="(['pending', 'changes_requested', 'active', 'suspended', 'all'] as const).map((value) => ({ value, label: value === 'all' ? t('page.common.all') : t(`page.openPlatform.state.${value}`) }))"
      />
      <template v-if="rows.length === 0">
        <LoadState
          :status="apps.status.value"
          :error="apps.error.value"
          :empty="true"
          :empty-text="t('page.openPlatform.empty')"
          @retry="reloadApps"
        />
        <div v-if="apps.status.value === 'ready' && apps.next.value" class="mt-4 flex justify-center">
          <Button :loading="apps.appending.value" @click="apps.loadMore">{{ t('page.common.loadMore') }}</Button>
        </div>
      </template>
      <template v-else>
        <Table :columns="columns" :data-source="rows" :pagination="false" row-key="id" size="middle" :scroll="{ x: 760 }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'name'">
              <div class="font-medium">{{ record.name }}</div>
            </template>
            <template v-else-if="column.key === 'type'">{{ t(`page.openPlatform.clientTypes.${record.client_type}`) }}</template>
            <template v-else-if="column.key === 'scopes'">
              <Tag v-for="scope in record.requested_scopes" :key="scope" :color="record.approved_scopes.includes(scope) ? 'green' : undefined">{{ t(`page.openPlatform.scopes.${scope}`) }}</Tag>
            </template>
            <template v-else-if="column.key === 'state'"><Tag :color="stateColor[record.state as Application['state']]">{{ t(`page.openPlatform.state.${record.state}`) }}</Tag></template>
            <template v-else-if="column.key === 'created'">{{ format.dateTime(record.created_at) }}</template>
            <template v-else-if="column.key === 'action'">
              <Button type="link" size="small" @click="open(record as Application)">{{ t('page.openPlatform.review') }}</Button>
            </template>
          </template>
        </Table>
        <div class="mt-4 flex justify-center">
        <LoadState v-if="apps.items.value.length && apps.error.value" status="error" :error="apps.error.value" @retry="apps.loadMore()" />
          <Button v-if="apps.next.value" :loading="apps.appending.value" @click="apps.loadMore">{{ t('page.common.loadMore') }}</Button>
        </div>
      </template>
    </Card>

    <Drawer :open="!!selected" width="min(640px, 100vw)" :title="selected?.name" :mask-closable="false" destroy-on-close @close="close">
      <div v-if="selected" class="flex flex-col gap-4">
        <Alert v-if="comparing" type="info" show-icon :message="t('page.common.compareNotice')" :description="savedAppSummary" />
        <Descriptions :column="1" size="small" bordered>
          <DescriptionsItem :label="t('page.openPlatform.clientId')"><code>{{ selected.id }}</code></DescriptionsItem>
          <DescriptionsItem :label="t('page.common.status')"><Tag :color="stateColor[selected.state]">{{ t(`page.openPlatform.state.${selected.state}`) }}</Tag></DescriptionsItem>
          <DescriptionsItem :label="t('page.openPlatform.clientType')">{{ t(`page.openPlatform.clientTypes.${selected.client_type}`) }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.openPlatform.purpose')"><span class="whitespace-pre-wrap">{{ selected.purpose }}</span></DescriptionsItem>
          <DescriptionsItem :label="t('page.openPlatform.redirects')">
            <code v-for="uri in selected.redirect_uris" :key="uri" class="block break-all">{{ uri }}</code>
          </DescriptionsItem>
        </Descriptions>

        <Form layout="vertical" @submit.prevent="submit">
          <FormItem :label="t('page.openPlatform.decision')">
            <RadioGroup v-model:value="form.decision" :disabled="review.busy.value || review.uncertain.value">
              <Radio v-for="value in decisions" :key="value" :value="value">{{ t(`page.openPlatform.decisions.${value}`) }}</Radio>
            </RadioGroup>
          </FormItem>
          <p class="text-muted-foreground -mt-2 mb-4 text-sm">{{ t(`page.openPlatform.decisionHint.${form.decision}`) }}</p>
          <template v-if="form.decision === 'approve'">
            <FormItem :label="t('page.openPlatform.approvedScopes')">
              <CheckboxGroup v-model:value="form.scopes" :disabled="review.busy.value || review.uncertain.value" class="flex flex-col gap-1">
                <Checkbox v-for="scope in selected.requested_scopes" :key="scope" :value="scope">{{ t(`page.openPlatform.scopes.${scope}`) }}</Checkbox>
              </CheckboxGroup>
            </FormItem>
            <div class="grid gap-x-4 sm:grid-cols-3">
              <FormItem :label="t('page.openPlatform.grantSeconds')" html-for="open-platform-grant">
                <NumericDraft :before="appFormState(selected).grantSeconds" :minimum="60" :maximum="policyLimits.grantSeconds" id="open-platform-grant" v-model:value="form.grantSeconds" class="w-full" :disabled="review.busy.value || review.uncertain.value" />
              </FormItem>
              <FormItem :label="t('page.openPlatform.tokenSeconds')" html-for="open-platform-token">
                <NumericDraft :before="appFormState(selected).tokenSeconds" :minimum="60" :maximum="Math.min(form.grantSeconds ?? policyLimits.tokenSeconds, policyLimits.tokenSeconds)" id="open-platform-token" v-model:value="form.tokenSeconds" class="w-full" :disabled="review.busy.value || review.uncertain.value" />
              </FormItem>
              <FormItem :label="t('page.openPlatform.dailyQuota')" html-for="open-platform-quota">
                <NumericDraft :before="appFormState(selected).dailyQuota" :minimum="1" :maximum="policyLimits.dailyQuota" id="open-platform-quota" v-model:value="form.dailyQuota" class="w-full" :disabled="review.busy.value || review.uncertain.value" />
              </FormItem>
            </div>
            <Alert v-if="!policy" type="warning" show-icon :message="t('page.openPlatform.invalidPolicy', { grantMax: format.number(policyLimits.grantSeconds), tokenMax: format.number(policyLimits.tokenSeconds), quotaMax: format.number(policyLimits.dailyQuota) })" />
          </template>
          <Alert v-if="review.error.value === 'conflict' && comparison.error.value" type="error" role="alert" :message="errorText(comparison.error.value)" />
          <MutationAlert :busy="review.busy.value" :error="review.error.value" :uncertain="review.uncertain.value" :success="success" @retry="retry" />
          <div class="mt-4 flex flex-wrap gap-2">
            <Button type="primary" html-type="submit" :danger="form.decision === 'suspend'" :loading="review.busy.value" :disabled="!valid || review.uncertain.value || review.error.value === 'conflict'">
              {{ t(`page.openPlatform.submit.${form.decision}`) }}
            </Button>
            <Button v-if="review.error.value === 'conflict'" :loading="comparison.status.value === 'loading'" @click="comparison.reload">{{ t('page.common.reloadCompare') }}</Button>
          </div>
        </Form>
      </div>
    </Drawer>
  </AdminPage>
</template>
