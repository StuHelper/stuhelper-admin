<script setup lang="ts">
import AmountDraft from '#/shared/ui/AmountDraft.vue';
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Channel, Offer, RewardObjectType, Rule, RuleInput } from './api';

import { scopedKey, staleTimes } from '@stuhelper/sdk/query-keys';
import { computed, reactive, ref } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Drawer, Form, FormItem, Input, Select, Switch, Table, Tag } from 'ant-design-vue';

import { useCapabilities } from '#/shared/capabilities';
import { useMutation, useScopedQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { minorText, newBillingConfigId, parseMinor, rewardObjectTypes, useBillingAdmin } from './api';
import { durationEditor, secondsPerDay, useDurationLabel } from './duration';
import { useMoney } from './money';

/**
 * Payment channels, points offers and reward rules, including disabled ones.
 * Offers and rules carry a version: saving sends the version that was read and
 * the server rejects the save when someone changed it meanwhile. A rule change
 * applies from the moment it is saved.
 */
type Kind = 'channel' | 'offer' | 'rule';
type RuleScope = 'account' | 'legacy' | RewardObjectType;
const { t } = useI18n();
const format = useFormat();
const money = useMoney();
const api = useBillingAdmin();
const capabilities = useCapabilities();
const ledgerOnly = computed(() => capabilities.has('billing.ledger-only') && capabilities.status.value === 'ready');
const durationLabel = useDurationLabel();

const channelsQuery = useScopedQuery<Channel[]>(
  (scope) => scopedKey(scope, 'billing', 'channels'),
  (signal) => api.channels(signal),
  { immediate: true, enabled: () => !ledgerOnly.value, staleTime: staleTimes.sensitive },
);
const offersQuery = useScopedQuery<Offer[]>(
  (scope) => scopedKey(scope, 'billing', 'offers'),
  (signal) => api.offers(signal),
  { immediate: true, enabled: () => !ledgerOnly.value, staleTime: staleTimes.sensitive },
);
const rulesQuery = useScopedQuery<Rule[]>(
  (scope) => scopedKey(scope, 'billing', 'rules'),
  (signal) => api.rules(signal),
  { immediate: true, staleTime: staleTimes.sensitive },
);

const channels = computed<Channel[]>({
  get: () => (ledgerOnly.value ? [] : (channelsQuery.data.value ?? [])),
  set: (value) => { channelsQuery.data.value = value; },
});
const offers = computed<Offer[]>({
  get: () => (ledgerOnly.value ? [] : (offersQuery.data.value ?? [])),
  set: (value) => { offersQuery.data.value = value; },
});
const rules = computed<Rule[]>({
  get: () => rulesQuery.data.value ?? [],
  set: (value) => { rulesQuery.data.value = value; },
});

const status = computed<'error' | 'loading' | 'ready'>(() => {
  const active = ledgerOnly.value ? [rulesQuery] : [channelsQuery, offersQuery, rulesQuery];
  if (active.some((q) => q.status.value === 'loading' || q.status.value === 'idle')) return 'loading';
  if (active.some((q) => q.status.value === 'error')) return 'error';
  return 'ready';
});
const loadError = computed(() => {
  const active = ledgerOnly.value ? [rulesQuery] : [channelsQuery, offersQuery, rulesQuery];
  return active.find((q) => q.error.value)?.error.value ?? '';
});

async function load() {
  await Promise.all([
    ledgerOnly.value ? Promise.resolve() : channelsQuery.reload(),
    ledgerOnly.value ? Promise.resolve() : offersQuery.reload(),
    rulesQuery.reload(),
  ]);
}

// One drawer edits any of the three kinds; amounts are typed in yuan and days.
const editing = ref<Kind>();
const isNew = ref(false);
const form = reactive(snapshotFor('rule'));
const original = ref<typeof form>();
const period = computed(() => durationEditor(original.value?.periodSeconds));
const validity = computed(() => durationEditor(original.value?.validSeconds));
const write = useMutation();
const comparing = ref(false);
const success = ref('');
const locked = computed(() => write.busy.value || write.uncertain.value);
const dirty = computed(() => !!editing.value && JSON.stringify(form) !== JSON.stringify(original.value));
useLeaveGuard(() => (write.uncertain.value ? t('page.common.leaveUncertain') : (dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : '')));

function snapshotFor(kind: Kind, item?: Channel | Offer | Rule, id = '') {
  const base = { id, enabled: true, amounts: '', originalRefunds: true, amount: '', points: 0, validSeconds: 0, periodSeconds: secondsPerDay, limit: 1, scope: 'account' as RuleScope, version: 0 };
  if (kind === 'channel' && item) {
    const channel = item as Channel;
    Object.assign(base, { id: channel.id, enabled: channel.enabled, amounts: channel.amounts_minor.map((value) => minorText(value)).join(', '), originalRefunds: channel.original_refunds });
  } else if (kind === 'offer' && item) {
    const offer = item as Offer;
    Object.assign(base, { id: offer.id, enabled: offer.enabled, amount: minorText(offer.amount_minor), points: offer.points, validSeconds: offer.valid_seconds, version: offer.version });
  } else if (kind === 'rule' && item) {
    const rule = item as Rule;
    Object.assign(base, { id: rule.id, enabled: rule.enabled, points: rule.points, validSeconds: rule.valid_seconds, periodSeconds: rule.period_seconds, limit: rule.limit, scope: rule.object_scoped ? rule.object_type ?? 'legacy' : 'account', version: rule.version });
  }
  return base;
}

function edit(kind: Kind, item?: Channel | Offer | Rule) {
  editing.value = kind;
  isNew.value = !item;
  comparing.value = false;
  success.value = '';
  write.dismiss();
  const id = !item && kind !== 'channel' ? newBillingConfigId(kind) : '';
  Object.assign(form, snapshotFor(kind, item, id));
  original.value = { ...form };
}
function close() {
  if (!locked.value) editing.value = undefined;
}

const amounts = computed(() => {
  const parts = form.amounts.split(/[,，\s]+/u).filter(Boolean);
  const values = parts.map((part) => parseMinor(part));
  return values.every((value) => value !== undefined && value > 0) && values.length > 0 && values.length <= 100 && new Set(values).size === values.length ? (values as number[]) : undefined;
});
const offerAmount = computed(() => parseMinor(form.amount));
const ruleScopes = computed(() => {
  const choices: RuleScope[] = form.scope === 'legacy' ? ['legacy'] : ['account', ...rewardObjectTypes];
  return choices.map(value => ({ value, label: t(`billingReward.${value}`) }));
});
const ready = computed(() => {
  if (editing.value === 'channel') {
    // A payment channel's existing public identity belongs to its provider.
    const newChannelIdentityValid = /^[\w.:-]{1,128}$/u.test(form.id) && !channels.value.some(channel => channel.id === form.id);
    return !!amounts.value && (!isNew.value || newChannelIdentityValid);
  }
  if (!Number.isSafeInteger(form.points) || form.points < 1 ||
      !validity.value.valid(form.validSeconds, 0)) return false;
  if (editing.value === 'offer') return !!offerAmount.value;
  return period.value.valid(form.periodSeconds, 1) &&
    Number.isSafeInteger(form.limit) && form.limit >= 1;
});

async function save() {
  const kind = editing.value;
  if (!kind || !ready.value) return;
  let result: Channel | Offer | Rule | undefined;
  if (kind === 'channel') {
    const body: Channel = { id: form.id, enabled: form.enabled, amounts_minor: amounts.value ?? [], original_refunds: form.originalRefunds };
    result = await write.run(`channel:${body.id}`, body, (value, key) => api.saveChannel(value, key));
  } else if (kind === 'offer') {
    const body: Offer = { id: form.id, enabled: form.enabled, amount_minor: offerAmount.value ?? 0, points: form.points, valid_seconds: form.validSeconds, version: form.version };
    result = await write.run(`offer:${body.id}:${body.version}`, body, (value, key) => api.saveOffer(value, key));
  } else {
    const body: RuleInput = {
      id: form.id, enabled: form.enabled, points: form.points,
      valid_seconds: form.validSeconds,
      period_seconds: form.periodSeconds,
      limit: form.limit, object_scoped: form.scope !== 'account', version: form.version,
      ...(form.scope !== 'account' && form.scope !== 'legacy' ? { object_type: form.scope } : {}),
    };
    result = await write.run(`rule:${body.id}:${body.version}`, body, (value, key) => api.saveRule(value, key));
  }
  if (result) saved(kind, result);
}
async function retry() {
  const kind = editing.value;
  const result = (await write.retry()) as Channel | Offer | Rule | undefined;
  if (kind && result) saved(kind, result);
}
function saved(kind: Kind, result: Channel | Offer | Rule) {
  const replace = <T extends { id: string }>(list: T[], item: T) => (list.some((entry) => entry.id === item.id) ? list.map((entry) => (entry.id === item.id ? item : entry)) : [...list, item]);
  if (kind === 'channel') channels.value = replace(channels.value, result as Channel);
  else if (kind === 'offer') offers.value = replace(offers.value, result as Offer);
  else rules.value = replace(rules.value, result as Rule);
  if ('version' in result) form.version = result.version;
  isNew.value = false;
  comparing.value = false;
  original.value = { ...form };
  success.value = t('page.common.saved');
}

async function reloadCompare() {
  const kind = editing.value;
  if (!kind) return;
  await load();
  if (status.value !== 'ready') return;
  let latest: Channel | Offer | Rule | undefined;
  if (kind === 'channel') latest = channels.value.find((item) => item.id === form.id);
  else if (kind === 'offer') latest = offers.value.find((item) => item.id === form.id);
  else latest = rules.value.find((item) => item.id === form.id);
  if (latest && 'version' in latest) form.version = latest.version;
  original.value = snapshotFor(kind, latest, form.id);
  write.dismiss();
  comparing.value = true;
}

const savedSummary = computed(() => {
  const kind = editing.value;
  if (kind === 'channel') {
    const current = channels.value.find((item) => item.id === form.id);
    return current ? format.value.list(current.amounts_minor.map((value) => money.cny(value))) : t('page.common.empty');
  }
  if (kind === 'offer') {
    const current = offers.value.find((item) => item.id === form.id);
    return current ? `${money.ivory(current.amount_minor)} · ${money.points(current.points)} · ${durationLabel(current.valid_seconds)}` : t('page.common.empty');
  }
  if (kind === 'rule') {
    const current = rules.value.find((item) => item.id === form.id);
    return current ? `${money.points(current.points)} · ${t('page.billing.config.limitText', { limit: format.value.number(current.limit), period: durationLabel(current.period_seconds) })}` : t('page.common.empty');
  }
  return '';
});

const channelColumns = computed(() => [
  { key: 'channel', title: t('page.billing.channel') },
  { key: 'enabled', title: t('page.common.status') },
  { key: 'amounts', title: t('page.billing.config.amounts') },
  { key: 'refunds', title: t('page.billing.config.originalRefunds') },
  { key: 'action', title: t('page.common.operation') },
]);
const offerColumns = computed(() => [
  { key: 'enabled', title: t('page.common.status') },
  { key: 'price', title: t('page.billing.config.price') },
  { key: 'points', title: t('page.billing.config.points') },
  { key: 'valid', title: t('page.billing.config.validity') },
  { key: 'version', title: t('page.common.revision') },
  { key: 'action', title: t('page.common.operation') },
]);
const ruleColumns = computed(() => [
  { key: 'enabled', title: t('page.common.status') },
  { key: 'points', title: t('page.billing.config.points') },
  { key: 'limit', title: t('page.billing.config.limitColumn') },
  { key: 'valid', title: t('page.billing.config.validity') },
  { key: 'effective', title: t('page.billing.config.effective') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <AdminPage :title="t('page.billing.config.title')" :description="t('page.billing.config.intro')">
    <Card v-if="status !== 'ready'" :bordered="false">
      <LoadState :status="status" :error="loadError" @retry="load" />
    </Card>
    <div v-else class="flex flex-col gap-4">
        <Alert v-if="ledgerOnly" type="info" show-icon :message="t('page.billing.ledgerOnly')" />
        <Card v-if="!ledgerOnly" :bordered="false" :title="t('page.billing.config.channels')">
          <Button class="mb-3" @click="edit('channel')">{{ t('page.billing.config.newChannel') }}</Button>
          <Table :columns="channelColumns" :data-source="channels" :pagination="false" row-key="id" size="middle" :scroll="{ x: 640 }" :locale="{ emptyText: t('page.common.empty') }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'channel'"><bdi>{{ record.id }}</bdi></template>
              <template v-else-if="column.key === 'enabled'"><Tag :color="record.enabled ? 'green' : undefined">{{ t(record.enabled ? 'page.billing.config.enabled' : 'page.billing.config.disabled') }}</Tag></template>
              <template v-else-if="column.key === 'amounts'">{{ format.list(record.amounts_minor.map((value: number) => money.cny(value))) }}</template>
              <template v-else-if="column.key === 'refunds'">{{ t(record.original_refunds ? 'page.billing.config.yes' : 'page.billing.config.no') }}</template>
              <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="edit('channel', record as Channel)">{{ t('page.common.edit') }}</Button></template>
            </template>
          </Table>
        </Card>
        <Card v-if="!ledgerOnly" :bordered="false" :title="t('page.billing.config.offers')">
          <Button class="mb-3" @click="edit('offer')">{{ t('page.billing.config.newOffer') }}</Button>
          <Table :columns="offerColumns" :data-source="offers" :pagination="false" row-key="id" size="middle" :scroll="{ x: 720 }" :locale="{ emptyText: t('page.common.empty') }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'enabled'"><Tag :color="record.enabled ? 'green' : undefined">{{ t(record.enabled ? 'page.billing.config.enabled' : 'page.billing.config.disabled') }}</Tag></template>
              <template v-else-if="column.key === 'price'">{{ money.ivory(record.amount_minor) }}</template>
              <template v-else-if="column.key === 'points'">{{ money.points(record.points) }}</template>
              <template v-else-if="column.key === 'valid'">{{ durationLabel(record.valid_seconds) }}</template>
              <template v-else-if="column.key === 'version'">{{ format.number(record.version) }}</template>
              <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="edit('offer', record as Offer)">{{ t('page.common.edit') }}</Button></template>
            </template>
          </Table>
        </Card>
        <Card :bordered="false" :title="t('page.billing.config.rules')">
          <Button class="mb-3" @click="edit('rule')">{{ t('page.billing.config.newRule') }}</Button>
          <Table :columns="ruleColumns" :data-source="rules" :pagination="false" row-key="id" size="middle" :scroll="{ x: 760 }" :locale="{ emptyText: t('page.common.empty') }">
            <template #bodyCell="{ column, record }">
              <template v-if="column.key === 'enabled'"><Tag :color="record.enabled ? 'green' : undefined">{{ t(record.enabled ? 'page.billing.config.enabled' : 'page.billing.config.disabled') }}</Tag></template>
              <template v-else-if="column.key === 'points'">{{ money.points(record.points) }}</template>
              <template v-else-if="column.key === 'limit'">
                {{ t('page.billing.config.limitText', { limit: format.number(record.limit), period: durationLabel(record.period_seconds) }) }}
                · {{ t(`billingReward.${record.object_scoped ? record.object_type ?? 'legacy' : 'account'}`) }}
              </template>
              <template v-else-if="column.key === 'valid'">{{ durationLabel(record.valid_seconds) }}</template>
              <template v-else-if="column.key === 'effective'">{{ format.dateTime(record.effective_at) }}</template>
              <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="edit('rule', record as Rule)">{{ t('page.common.edit') }}</Button></template>
            </template>
          </Table>
        </Card>
    </div>

    <Drawer :open="!!editing" :width="560" :title="editing ? t(`page.billing.config.edit.${editing}`) : ''" :mask-closable="false" destroy-on-close @close="close">
      <Form v-if="editing" layout="vertical" @submit.prevent="save">
        <Alert v-if="comparing" class="mb-4" type="info" show-icon :message="t('page.common.compareNotice')" :description="savedSummary" />
        <FormItem v-if="editing === 'channel' && isNew" :label="t('page.billing.channel')" required :extra="t('page.billing.config.idHint')" html-for="billing-config-id">
          <Input id="billing-config-id" v-model:value="form.id" :maxlength="128" :disabled="locked" autocomplete="off" />
        </FormItem>
        <FormItem>
          <Checkbox v-model:checked="form.enabled" :disabled="locked">{{ t('page.billing.config.enabled') }}</Checkbox>
        </FormItem>
        <template v-if="editing === 'channel'">
          <FormItem :label="t('page.billing.config.amounts')" required :extra="t('page.billing.config.amountsHint')" html-for="billing-config-amounts">
            <AmountDraft :before="original?.amounts" :invalid="!amounts" id="billing-config-amounts" v-model:value="form.amounts" :disabled="locked" autocomplete="off" />
          </FormItem>
          <FormItem :label="t('page.billing.config.originalRefunds')" :extra="t('page.billing.config.originalRefundsHint')" html-for="billing-config-refunds">
            <Switch id="billing-config-refunds" v-model:checked="form.originalRefunds" :disabled="locked" />
          </FormItem>
        </template>
        <FormItem v-if="editing === 'offer'" :label="t('page.billing.config.price')" required :extra="t('page.billing.config.priceHint')" html-for="billing-config-price">
          <AmountDraft :before="original?.amount" :invalid="!offerAmount" id="billing-config-price" v-model:value="form.amount" :disabled="locked" inputmode="decimal" autocomplete="off" />
        </FormItem>
        <template v-if="editing !== 'channel'">
          <FormItem :label="t('page.billing.config.points')" required html-for="billing-config-points">
            <NumericDraft :before="original?.points" id="billing-config-points" v-model:value="form.points" :minimum="1" :disabled="locked" />
          </FormItem>
          <FormItem :label="t(validity.days ? 'page.billing.config.validDays' : 'page.billing.config.validSeconds')" :extra="t('page.billing.config.validDaysHint')" html-for="billing-config-valid">
            <NumericDraft
              id="billing-config-valid"
              :before="validity.before"
              :value="validity.amount(form.validSeconds)"
              :minimum="0"
              :maximum="validity.maximum"
              :disabled="locked"
              @update:value="form.validSeconds = validity.seconds($event)"
            />
          </FormItem>
        </template>
        <template v-if="editing === 'rule'">
          <FormItem :label="t(period.days ? 'page.billing.config.periodDays' : 'page.billing.config.periodSeconds')" required html-for="billing-config-period">
            <NumericDraft
              id="billing-config-period"
              :before="period.before"
              :value="period.amount(form.periodSeconds)"
              :minimum="1"
              :maximum="period.maximum"
              :disabled="locked"
              @update:value="form.periodSeconds = period.seconds($event)"
            />
          </FormItem>
          <FormItem :label="t('page.billing.config.limit')" required :extra="t('page.billing.config.limitHint')" html-for="billing-config-limit">
            <NumericDraft :before="original?.limit" id="billing-config-limit" v-model:value="form.limit" :minimum="1" :disabled="locked" />
          </FormItem>
          <FormItem :label="t('billingReward.scope')" html-for="billing-config-scope">
            <Select id="billing-config-scope" v-model:value="form.scope" :aria-label="t('billingReward.scope')" :options="ruleScopes" :disabled="locked || form.scope === 'legacy'" @keydown.esc="stopExpandedSelectEscape" />
          </FormItem>
          <Alert v-if="form.scope === 'legacy'" class="mb-4" type="info" show-icon :message="t('billingReward.legacyNotice')" />
          <Alert class="mb-4" type="info" show-icon :message="t('page.billing.config.ruleNotice')" />
        </template>
        <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" :success="success" @retry="retry" />
        <div class="mt-4 flex gap-2">
          <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!ready || !dirty || write.uncertain.value">{{ t('page.common.save') }}</Button>
          <Button v-if="write.error.value === 'billing_conflict'" :disabled="locked" @click="reloadCompare">{{ t('page.common.reloadCompare') }}</Button>
        </div>
      </Form>
    </Drawer>
  </AdminPage>
</template>
