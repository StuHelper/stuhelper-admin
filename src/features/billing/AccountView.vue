<script setup lang="ts">
import AmountDraft from '#/shared/ui/AmountDraft.vue';
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Account, GrantInput, MembershipPlan, Order, PurchaseRefundInput, Target } from './api';

import type { UserMatch } from '#/features/information-query/api';

import { computed, getCurrentInstance, inject, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Descriptions, DescriptionsItem, Form, FormItem, Modal, Radio, RadioGroup, Select, Table, TabPane, Tabs, Tag } from 'ant-design-vue';

import { userFromJump } from '#/features/information-query/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { parseAccountIdentifier, useAccountJump } from '#/shared/account-jump';
import { ApiError, errorCode, isDeniedCode } from '#/shared/api/errors';
import { useCapabilities } from '#/shared/capabilities';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { sessionKey } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stateColor } from '#/shared/ui/state-color';

import { minorText, parseMinor, purchaseRefundCategories, useBillingAdmin } from './api';
import { useMoney } from './money';
import PaymentReview from './PaymentReview.vue';
import RewardObjectSelect from './RewardObjectSelect.vue';

/**
 * One account's wallet, orders and ledger, with the account-level actions:
 * refunding a points purchase, refunding a resource unlock or membership,
 * granting a reward by rule, revoking a reward and granting a membership.
 * Every read is audited by the server.
 */
const { t, te } = useI18n();
const format = useFormat();
const money = useMoney();
const errorText = useErrorText();
const api = useBillingAdmin();
const capabilities = useCapabilities();
const ledgerOnly = computed(() => capabilities.has('billing.ledger-only') && capabilities.status.value === 'ready');
const accountJump = useAccountJump();
const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;

const selection = shallowRef<UserMatch>();
const target = shallowRef<Target>();
const activeTab = useEnumRouteQuery('tab', ['orders', 'ledger', 'grant', 'membership', 'revoke'] as const, 'orders');
const account = shallowRef<Account>();
const orders = ref<Order[]>([]);
const ledger = ref<Account['ledger']['items']>([]);
const rewards = ref<Account['rewards']['items']>([]);
const cursors = reactive({ orders: '', ledger: '', rewards: '' });
const loading = ref(false);
const loadError = ref('');

onMounted(() => {
  const jumped = accountJump.consume('billing');
  if (jumped?.issuer && jumped.subject) selection.value = userFromJump(jumped);
});

watch(selection, (user, _previous, onCleanup) => {
  clearAccount();
  loadError.value = '';
  if (!user) return;
  const { issuer, subject } = parseAccountIdentifier(user.account);
  if (!issuer || !subject) return;
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  void lookup({ issuer, subject }, controller.signal);
});

async function lookup(next: Target, signal: AbortSignal) {
  loading.value = true;
  try {
    const result = await api.account(next, {}, signal);
    if (signal.aborted) return;
    target.value = next;
    show(result);
  } catch (error) {
    if (!signal.aborted) clearAccount(errorCode(error));
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}
function show(result: Account) {
  account.value = result;
  orders.value = result.orders.items;
  ledger.value = result.ledger.items;
  rewards.value = result.rewards.items;
  cursors.orders = result.orders.next;
  cursors.ledger = result.ledger.next;
  cursors.rewards = result.rewards.next;
}
async function more(kind: 'ledger' | 'orders' | 'rewards') {
  const current = target.value;
  if (!current || loading.value) return;
  loading.value = true;
  loadError.value = '';
  try {
    const result = await api.account(current, { [kind]: cursors[kind] });
    if (target.value !== current) return;
    if (kind === 'orders') orders.value.push(...result.orders.items);
    else if (kind === 'ledger') ledger.value.push(...result.ledger.items);
    else rewards.value.push(...result.rewards.items);
    cursors[kind] = result[kind].next;
  } catch (error) {
    if (target.value !== current) return;
    loadError.value = errorCode(error);
    if (error instanceof ApiError && error.denied) clearAccount(loadError.value);
  } finally {
    if (target.value === current) loading.value = false;
  }
}
async function refresh() {
  const current = target.value;
  if (current) {
    const result = await api.account(current).catch((error: unknown) => {
      loadError.value = errorCode(error);
      if (error instanceof ApiError && error.denied) clearAccount(loadError.value);
    });
    if (result && target.value === current) show(result);
  }
}

// Account actions share one mutation so a lost response is retried as the same request.
const write = useMutation();
const success = ref('');
const locked = computed(() => write.busy.value || write.uncertain.value);
useLeaveGuard(() => (write.uncertain.value ? t('page.common.leaveUncertain') : (write.busy.value ? t('page.common.leaveUnsaved') : '')));

function clearAccount(code = '') {
  account.value = undefined;
  target.value = undefined;
  orders.value = [];
  ledger.value = [];
  rewards.value = [];
  cursors.rewards = '';
  loading.value = false;
  Object.assign(revokeForm, { event: undefined, restoreQuota: false });
  cursors.orders = '';
  cursors.ledger = '';
  grantRuleID.value = undefined;
  grantObject.value = undefined;
  rules.clear();
  refunding.value = undefined;
  reviewing.value = undefined;
  commerce.value = undefined;
  write.dismiss();
  if (code) loadError.value = code;
}

watch(() => session?.state.value, (state) => {
  if (state === 'guest') {
    selection.value = undefined;
    clearAccount();
  }
});
watch(() => write.error.value, (code) => {
  if (code && isDeniedCode(code)) clearAccount(code);
});
async function after(result: unknown, message: string) {
  if (result === undefined) return;
  success.value = message;
  await refresh();
}

const refunding = shallowRef<Order>();
const refundCategory = ref<PurchaseRefundInput['category']>();
function openPurchaseRefund(order: Order) {
  refundCategory.value = undefined;
  refunding.value = order;
}
async function refundPurchase() {
  const order = refunding.value;
  if (!order || !target.value || !refundCategory.value) return;
  success.value = '';
  const body: PurchaseRefundInput = { target: target.value, purchase_id: order.id, category: refundCategory.value };
  const result = await write.run(`purchase-refund:${order.id}`, body, (value, key) => api.purchaseRefund(value, key));
  if (result) refunding.value = undefined;
  await after(result, t('page.billing.accounts.refunded'));
}

// Orders whose automatic payment queries ran out, handled with the shared review form.
const reviewing = shallowRef<Order>();
const paymentReview = useTemplateRef('paymentReview');
async function reviewed(_order: Order, action: string) {
  reviewing.value = undefined;
  await after(true, t(`page.billing.refunds.done.review.${action}`));
}

const rules = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "billing", "AccountView", "rules"], (signal) => api.rules(signal), { onDenied: error => clearAccount(errorCode(error)) });
const grantRuleID = ref<string>();
const grantObject = ref<string>();
const grantRule = computed(() => rules.data.value?.find(item => item.id === grantRuleID.value));
const hasLegacyRules = computed(() => rules.data.value?.some(rule => rule.enabled && rule.object_scoped && !rule.object_type));
watch(grantRule, () => { grantObject.value = undefined; });
const billingDays = (seconds: number) => t('page.billing.config.days', { days: format.value.number(seconds / 86_400, { maximumFractionDigits: 2 }) });
const grantOptions = computed(() => (rules.data.value ?? []).map(rule => ({
  value: rule.id,
  label: [
    money.points(rule.points),
    t('page.billing.config.limitText', { limit: format.value.number(rule.limit), period: billingDays(rule.period_seconds) }),
    t(`billingReward.${rule.object_scoped ? rule.object_type ?? 'legacy' : 'account'}`),
    format.value.dateTime(rule.effective_at),
  ].join(' · '),
  disabled: !rule.enabled || (rule.object_scoped && !rule.object_type),
})));
const grantReady = computed(() => grantRule.value?.enabled && (!grantRule.value.object_scoped || (!!grantRule.value.object_type && !!grantObject.value)));
async function grant() {
  const rule = grantRule.value;
  if (!target.value || !rule || !grantReady.value) return;
  success.value = '';
  const body: GrantInput = {
    target: target.value,
    event: {
      event_id: crypto.randomUUID(),
      rule_id: rule.id,
      object_id: grantObject.value ?? '',
      ...(rule.object_type ? { object_type: rule.object_type } : {}),
      occurred_at: new Date().toISOString(),
    },
  };
  const result = await write.run(`grant:${body.event.event_id}`, body, (value, key) => api.grant(value, key));
  if (result || write.error.value === 'billing_not_found') grantObject.value = undefined;
  if (write.error.value === 'billing_conflict') await rules.reload();
  await after(result, result ? t(`page.billing.accounts.rewardState.${result.state}`) : '');
}
const revokeForm = reactive({ event: undefined as string | undefined, restoreQuota: false });
const revokeOptions = computed(() => rewards.value.filter(reward => !reward.revoked && reward.state === 'granted')
  .map(reward => ({ value: reward.event_id, label: `${format.value.dateTime(reward.occurred_at)} · ${money.points(reward.points)}` })));
async function revoke() {
  if (!target.value || !revokeForm.event) return;
  success.value = '';
  const body = { target: target.value, event_id: revokeForm.event, restore_quota: revokeForm.restoreQuota };
  const result = await write.run(`revoke:${body.event_id}`, body, (value, key) => api.revoke(value, key));
  if (result) Object.assign(revokeForm, { event: undefined, restoreQuota: false });
  await after(result, t('page.billing.accounts.revoked'));
}
// Resource unlocks are refunded in full. A membership refund may be partial; it ends
// the order's remaining period and moves later periods forward.
const commerce = shallowRef<Order>();
const commerceForm = reactive({ amount: '', points: undefined as number | undefined });
const paidInPoints = (order: Order) => order.account === 'points';
const isMembershipGrant = (order: Order) => order.kind === 'membership' && !order.account && order.amount_minor === 0;
function canReverse(order: Order) {
  return (order.state === 'fulfilled' || order.state === 'succeeded')
    && (isMembershipGrant(order) || ((order.kind === 'membership' || order.kind === 'resource_unlock') && order.amount_minor > 0));
}
function openCommerce(order: Order) {
  commerce.value = order;
  success.value = '';
  write.dismiss();
  Object.assign(commerceForm, { amount: minorText(order.amount_minor), points: order.amount_minor });
}
const commerceAmount = computed(() => {
  const order = commerce.value;
  if (!order) return undefined;
  if (order.kind === 'resource_unlock' || isMembershipGrant(order)) return order.amount_minor;
  const value = paidInPoints(order) ? commerceForm.points : parseMinor(commerceForm.amount);
  return value !== undefined && Number.isSafeInteger(value) && value > 0 && value <= order.amount_minor ? value : undefined;
});
async function refundCommerce() {
  const order = commerce.value;
  const amount = commerceAmount.value;
  if (!order || !target.value || amount === undefined) return;
  success.value = '';
  const body = { target: target.value, order_id: order.id, amount };
  const result = await write.run(`commerce-refund:${order.id}`, body, (value, key) => api.commerceRefund(value, key));
  if (result) commerce.value = undefined;
  await after(result, t(isMembershipGrant(order) ? 'page.billing.accounts.membershipGrantRevoked' : 'page.billing.accounts.commerceRefunded'));
}

// A granted membership is recorded as a zero-price order.
const plans = shallowRef<MembershipPlan[]>([]);
const plansError = ref('');
async function loadPlans() {
  if (plans.value.length > 0) return;
  plansError.value = '';
  try {
    plans.value = await api.plans();
  } catch (error) {
    plansError.value = errorCode(error);
  }
}
const membershipForm = reactive({ plan: undefined as string | undefined });
async function grantMembership() {
  if (!target.value || !membershipForm.plan) return;
  success.value = '';
  const body = { target: target.value, plan_id: membershipForm.plan };
  const result = await write.run(`membership-grant:${body.plan_id}`, body, (value, key) => api.grantMembership(value, key));
  if (result) Object.assign(membershipForm, { plan: undefined });
  await after(result, t('page.billing.accounts.membershipGranted'));
}
async function retry() {
  const result = await write.retry();
  // The retried request is the original one; a refund closes its dialog.
  if (result !== undefined) {
    refunding.value = undefined;
    commerce.value = undefined;
  }
  await after(result, t('page.billing.accounts.recorded'));
}

const orderColumns = computed(() => [
  { key: 'created', title: t('page.common.createdAt') },
  { key: 'kind', title: t('page.billing.orderKind') },
  { key: 'amount', title: t('page.billing.amount') },
  { key: 'state', title: t('page.common.status') },
  { key: 'action', title: t('page.common.operation') },
]);

function syncTabData(key: string) {
  if (!account.value || ledgerOnly.value) return;
  if (key === 'grant') void rules.reload();
  else if (key === 'membership') void loadPlans();
}

watch([account, activeTab], ([loaded, tabKey]) => {
  if (loaded) syncTabData(tabKey);
});
const ledgerColumns = computed(() => [
  { key: 'created', title: t('page.common.createdAt') },
  { key: 'kind', title: t('page.billing.entryKind') },
  { key: 'amount', title: t('page.billing.amount') },
  { key: 'reference', title: t('page.billing.reference') },
]);
const signed = (entry: Account['ledger']['items'][number]) => (entry.asset === 'points' ? money.points(entry.amount) : money.ivory(entry.amount));
const ledgerKindText = (kind: string) => (te(`page.billing.ledgerKind.${kind}`) ? t(`page.billing.ledgerKind.${kind}`) : (te(`page.billing.kind.${kind}`) ? t(`page.billing.kind.${kind}`) : kind));
</script>

<template>
  <AdminPage :title="t('page.billing.accounts.title')" :description="t('page.billing.accounts.intro')">
    <div class="flex flex-col gap-4">
      <Card :bordered="false">
        <UserSearch
          v-model="selection"
          selector
          input-id="billing-user"
          :disabled="loading || locked || paymentReview?.locked"
        />
      </Card>
      <Alert v-if="loadError" type="error" show-icon role="alert" :message="errorText(loadError)" />
      <template v-if="account && target">
        <Card :bordered="false" :title="t('page.billing.accounts.wallet')">
          <Alert v-if="account.wallet.frozen" class="mb-4" type="warning" show-icon :message="t('page.billing.accounts.frozen')" />
          <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
            <DescriptionsItem :label="t('page.billing.accounts.points')">{{ money.points(account.wallet.points) }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.accounts.debt')">{{ money.points(account.wallet.debt_points) }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.accounts.ivory')">{{ money.ivory(account.wallet.ivory_minor) }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.accounts.frozenIvory')">{{ money.ivory(account.wallet.frozen_ivory_minor) }}</DescriptionsItem>
          </Descriptions>
        </Card>
        <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" :success="success" @retry="retry" />
        <Card :bordered="false">
          <Alert v-if="ledgerOnly" type="info" show-icon :message="t('page.billing.ledgerOnly')" class="mb-4" />
          <Tabs v-model:active-key="activeTab">
            <TabPane key="orders" :tab="t('page.billing.accounts.orders')">
              <Table :columns="orderColumns" :data-source="orders" :pagination="false" row-key="id" size="small" :scroll="{ x: 640 }" :locale="{ emptyText: t('page.common.empty') }">
                <template #bodyCell="{ column, record }">
                  <template v-if="column.key === 'created'">{{ format.dateTime(record.created_at) }}</template>
                  <template v-else-if="column.key === 'kind'">{{ t(`page.billing.kind.${record.kind}`) }}</template>
                  <template v-else-if="column.key === 'amount'">{{ money.order(record as Order) }}</template>
                  <template v-else-if="column.key === 'state'"><Tag :color="stateColor(record.state)">{{ t(`page.billing.orderState.${record.state}`) }}</Tag></template>
                  <template v-else-if="column.key === 'action' && !ledgerOnly">
                    <Button v-if="record.kind === 'purchase' && record.state === 'succeeded'" type="link" size="small" :disabled="locked" @click="openPurchaseRefund(record as Order)">{{ t('page.billing.accounts.refundPurchase') }}</Button>
                    <Button v-else-if="canReverse(record as Order)" type="link" size="small" :disabled="locked" @click="openCommerce(record as Order)">{{ t(isMembershipGrant(record as Order) ? 'page.billing.accounts.revokeMembershipGrant' : 'page.billing.accounts.refundCommerce') }}</Button>
                    <Button v-else-if="record.state === 'needs_review'" type="link" size="small" :disabled="locked" @click="reviewing = record as Order">{{ t('page.billing.review.open') }}</Button>
                  </template>
                </template>
              </Table>
              <div class="mt-3 flex justify-center"><Button v-if="cursors.orders" :loading="loading" @click="more('orders')">{{ t('page.common.loadMore') }}</Button></div>
            </TabPane>
            <TabPane key="ledger" :tab="t('page.billing.accounts.ledger')">
              <Table :columns="ledgerColumns" :data-source="ledger" :pagination="false" row-key="id" size="small" :scroll="{ x: 560 }" :locale="{ emptyText: t('page.common.empty') }">
                <template #bodyCell="{ column, record }">
                  <template v-if="column.key === 'created'">{{ format.dateTime(record.created_at) }}</template>
                  <template v-else-if="column.key === 'kind'">{{ ledgerKindText(record.kind) }}</template>
                  <template v-else-if="column.key === 'amount'">{{ signed(record as Account['ledger']['items'][number]) }}</template>
                  <template v-else-if="column.key === 'reference'"><code class="break-all text-xs">{{ record.reference }}</code></template>
                </template>
              </Table>
              <div class="mt-3 flex justify-center"><Button v-if="cursors.ledger" :loading="loading" @click="more('ledger')">{{ t('page.common.loadMore') }}</Button></div>
            </TabPane>
            <TabPane v-if="!ledgerOnly" key="grant" :tab="t('page.billing.accounts.grant')">
              <Alert v-if="rules.error.value" class="mb-4" type="error" show-icon :message="errorText(rules.error.value)" />
              <Alert v-if="hasLegacyRules" class="mb-4" type="info" show-icon :message="t('billingReward.legacyNotice')" />
              <Form layout="vertical" class="max-w-2xl" @submit.prevent="grant">
                <FormItem :label="t('page.billing.accounts.rule')" required html-for="billing-grant-rule">
                  <Select id="billing-grant-rule" v-model:value="grantRuleID" :disabled="locked" :loading="rules.status.value === 'loading'" :options="grantOptions" />
                </FormItem>
                <FormItem v-if="grantRule?.object_type" :label="t('page.billing.accounts.object')" required html-for="billing-grant-object">
                  <RewardObjectSelect
                    :key="`${grantRule.id}:${grantRule.version}`"
                    v-model="grantObject"
                    :disabled="locked"
                    :kind="grantRule.object_type"
                    :rule="grantRule.id"
                    @denied="clearAccount"
                  />
                </FormItem>
                <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!grantReady || write.uncertain.value">{{ t('page.billing.accounts.grantSubmit') }}</Button>
              </Form>
            </TabPane>
            <TabPane v-if="!ledgerOnly" key="membership" :tab="t('page.billing.accounts.membership')">
              <p class="text-muted-foreground mb-3 text-sm">{{ t('page.billing.accounts.membershipHint') }}</p>
              <Alert v-if="plansError" class="mb-4" type="error" show-icon :message="errorText(plansError)" />
              <Form layout="vertical" class="max-w-2xl" @submit.prevent="grantMembership">
                <FormItem :label="t('page.billing.accounts.plan')" required html-for="billing-membership-plan">
                  <Select id="billing-membership-plan" v-model:value="membershipForm.plan" :disabled="locked" :options="plans.map((plan) => ({ value: plan.id, label: `${plan.name} · ${billingDays(plan.valid_seconds)}`, disabled: !plan.enabled }))" />
                </FormItem>
                <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!membershipForm.plan || write.uncertain.value">{{ t('page.billing.accounts.membershipSubmit') }}</Button>
              </Form>
            </TabPane>
            <TabPane v-if="!ledgerOnly" key="revoke" :tab="t('page.billing.accounts.revoke')">
              <p class="text-muted-foreground mb-3 text-sm">{{ t('page.billing.accounts.revokeHint') }}</p>
              <Form layout="vertical" class="max-w-2xl" @submit.prevent="revoke">
                <FormItem :label="t('page.billing.accounts.rewardToRevoke')" required html-for="billing-revoke-event">
                  <Select id="billing-revoke-event" v-model:value="revokeForm.event" :options="revokeOptions" :disabled="locked" />
                  <Button v-if="cursors.rewards" class="mt-2" :loading="loading" @click="more('rewards')">{{ t('page.common.loadMore') }}</Button>
                </FormItem>
                <FormItem>
                  <Checkbox v-model:checked="revokeForm.restoreQuota" :disabled="locked">{{ t('page.billing.accounts.restoreQuota') }}</Checkbox>
                </FormItem>
                <Button danger type="primary" html-type="submit" :loading="write.busy.value" :disabled="!revokeForm.event || write.uncertain.value">{{ t('page.billing.accounts.revokeSubmit') }}</Button>
              </Form>
            </TabPane>
          </Tabs>
        </Card>
      </template>
    </div>

    <Modal :open="!!reviewing" :title="t('page.billing.review.title')" :footer="null" :mask-closable="false" :closable="!paymentReview?.locked" :keyboard="!paymentReview?.locked" destroy-on-close @cancel="!paymentReview?.locked && (reviewing = undefined)">
      <PaymentReview v-if="reviewing && target" :key="reviewing.id" ref="paymentReview" :order="reviewing" :target="target" @done="reviewed" @denied="clearAccount" />
    </Modal>

    <Modal :open="!!refunding" :title="t('page.billing.accounts.refundPurchase')" :footer="null" :mask-closable="false" @cancel="!locked && (refunding = undefined)">
      <template v-if="refunding">
        <p class="mb-3">{{ t('page.billing.accounts.refundSummary', { amount: money.order(refunding) }) }}</p>
        <Form layout="vertical" @submit.prevent="refundPurchase">
          <FormItem :label="t('page.billing.accounts.refundType')" required>
            <RadioGroup v-model:value="refundCategory" :disabled="locked">
              <Radio v-for="category in purchaseRefundCategories" :key="category" :value="category">{{ t(`page.billing.accounts.refundReason.${category}`) }}</Radio>
            </RadioGroup>
          </FormItem>
          <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" @retry="retry" />
          <div class="mt-4 flex gap-2">
            <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!refundCategory || write.uncertain.value">{{ t('page.billing.accounts.confirmRefund') }}</Button>
            <Button :disabled="locked" @click="refunding = undefined">{{ t('page.common.cancel') }}</Button>
          </div>
        </Form>
      </template>
    </Modal>
    <Modal :open="!!commerce" :title="t(commerce && isMembershipGrant(commerce) ? 'page.billing.accounts.revokeMembershipGrant' : 'page.billing.accounts.refundCommerce')" :footer="null" :mask-closable="false" @cancel="!locked && (commerce = undefined)">
      <template v-if="commerce">
        <p v-if="isMembershipGrant(commerce)" class="mb-3">{{ t('page.billing.accounts.membershipGrantRevocationSummary') }}</p>
        <p v-else class="mb-3">{{ t(commerce.kind === 'resource_unlock' ? 'page.billing.accounts.unlockRefundSummary' : 'page.billing.accounts.membershipRefundSummary', { amount: money.order(commerce) }) }}</p>
        <Form layout="vertical" @submit.prevent="refundCommerce">
          <template v-if="commerce.kind === 'membership' && !isMembershipGrant(commerce)">
            <FormItem v-if="paidInPoints(commerce)" :label="t('page.billing.accounts.refundPoints')" required html-for="commerce-refund-points">
              <NumericDraft :before="commerce.amount_minor" id="commerce-refund-points" v-model:value="commerceForm.points" :minimum="1" :maximum="commerce.amount_minor" :disabled="locked" />
            </FormItem>
            <FormItem v-else :label="t('page.billing.accounts.refundIvory')" required :validate-status="commerceAmount === undefined ? 'error' : undefined" html-for="commerce-refund-ivory">
              <AmountDraft :before="minorText(commerce.amount_minor)" :invalid="commerceAmount === undefined" id="commerce-refund-ivory" v-model:value="commerceForm.amount" inputmode="decimal" autocomplete="off" :disabled="locked" />
            </FormItem>
          </template>
          <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" @retry="retry" />
          <div class="mt-4 flex gap-2">
            <Button type="primary" danger html-type="submit" :loading="write.busy.value" :disabled="commerceAmount === undefined || write.uncertain.value">{{ t(isMembershipGrant(commerce) ? 'page.billing.accounts.confirmGrantRevocation' : 'page.billing.accounts.confirmRefund') }}</Button>
            <Button :disabled="locked" @click="commerce = undefined">{{ t('page.common.cancel') }}</Button>
          </div>
        </Form>
      </template>
    </Modal>
  </AdminPage>
</template>
