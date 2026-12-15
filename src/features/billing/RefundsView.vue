<script setup lang="ts">
import type { AdminOrder, ManualInput, Order, Payee, PaymentReviewInput, ReviewInput } from './api';

import { computed, getCurrentInstance, inject, onMounted, reactive, ref, shallowRef, useTemplateRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { useMediaQuery } from '@vueuse/core';
import { Alert, AutoComplete, Button, Card, Checkbox, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Input, Radio, RadioGroup, Segmented, Select, Table, Tag } from 'ant-design-vue';

import { ApiError, errorCode, isDeniedCode } from '#/shared/api/errors';
import { useMutation, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { sessionKey } from '#/shared/session';
import AccountJumpBar from '#/shared/ui/AccountJumpBar.vue';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { refundStates, useBillingAdmin, validBillingText } from './api';
import { useMoney } from './money';
import PaymentReview from './PaymentReview.vue';

/**
 * Refund workflow and payment exceptions share a queue surface. Late-payment
 * review records the channel outcome through the order review endpoint.
 */
type State = 'late_payment' | (typeof refundStates)[number];
const { t } = useI18n();
const format = useFormat();
const money = useMoney();
const api = useBillingAdmin();
const errorText = useErrorText();
const session = getCurrentInstance() ? inject(sessionKey, undefined) : undefined;
const filter = useEnumRouteQuery<State>('state', [...refundStates, 'late_payment'] as const, 'submitted');
const revokedError = ref('');
const compactFilter = useMediaQuery('(max-width: 767px)');
const stateOptions = computed(() =>
  [...refundStates, 'late_payment'].map((value) => ({
    value,
    label: t(value === 'late_payment' ? 'page.billing.review.late.queue' : `page.billing.orderState.${value}`),
  })),
);
function clearDenied() {
  selected.value = undefined;
  hidePayee();
}
const refunds = useScopedInfiniteQuery<AdminOrder>((s) => [s.principalId ?? 'anon', 'actor', "billing", "RefundsView", "refunds"], (after, signal) => filter.value === 'late_payment'
  ? api.latePayments(after, signal)
  : api.refunds(filter.value, after, signal), { onDenied: clearDenied });
onMounted(refunds.reload);
watch(filter, () => { revokedError.value = ''; void refunds.reload(); });

const selected = shallowRef<AdminOrder>();
const paymentReview = useTemplateRef('paymentReview');
const drawerTitle = computed(() => t(selected.value?.late_payment ? 'page.billing.review.late.title' : 'page.billing.refunds.drawer'));
const reviewForm = reactive({ approve: true, manual: false });
const manualForm = reactive({ succeeded: true, channel: '', reference: '' });
const write = useMutation({ onDenied: clearDenied });
const success = ref('');
const dirty = computed(() => !!selected.value && (!reviewForm.approve || reviewForm.manual || !manualForm.succeeded || !!manualForm.channel.trim() || !!manualForm.reference.trim()));
useLeaveGuard(() => (write.uncertain.value ? t('page.common.leaveUncertain') : (dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : '')));
const locked = computed(() => write.busy.value || write.uncertain.value);

const payoutChannels = shallowRef<{ label: string; value: string }[]>([]);
let loadingPayoutChannels = false;
async function loadPayoutChannels() {
  if (payoutChannels.value.length > 0 || loadingPayoutChannels) return;
  loadingPayoutChannels = true;
  try {
    const channels = await api.channels();
    payoutChannels.value = channels.map(({ id }) => ({ label: id, value: id }));
  } catch {
    // Operators can enter the actual payout channel when a configured option isn't available.
  } finally {
    loadingPayoutChannels = false;
  }
}
const visiblePayoutChannels = computed(() => payoutChannels.value.filter(({ value }) => value.toLowerCase().includes(manualForm.channel.toLowerCase())));

function open(order: AdminOrder) {
  selected.value = order;
  hidePayee();
  success.value = '';
  write.dismiss();
  Object.assign(reviewForm, { approve: true, manual: false });
  Object.assign(manualForm, { succeeded: true, channel: '', reference: '' });
  if (order.state === 'awaiting_manual') void loadPayoutChannels();
}
function close() {
  if (locked.value || paymentReview.value?.locked) return;
  selected.value = undefined;
  hidePayee();
}

// Payee details are decrypted only on request. The server needs a separate
// permission and returns them only after the read is audited; closing the
// drawer drops them from the page.
const payee = shallowRef<Payee>();
const payeeState = ref<'' | 'loading' | 'missing'>('');
const payeeError = ref('');
function hidePayee() {
  payee.value = undefined;
  payeeState.value = '';
  payeeError.value = '';
}
async function showPayee() {
  const order = selected.value;
  if (!order || payeeState.value === 'loading') return;
  hidePayee();
  payeeState.value = 'loading';
  try {
    payee.value = await api.payee(order.id, order.target);
    payeeState.value = '';
  } catch (error) {
    const code = errorCode(error);
    if (error instanceof ApiError && (error.status === 401 || code === 'unauthenticated' || code === 'billing_unauthenticated')) {
      revokeAccess(code);
      return;
    }
    payeeState.value = code === 'billing_not_found' || code === 'not_found' ? 'missing' : '';
    if (!payeeState.value) payeeError.value = code;
  }
}

function revokeAccess(code = '') {
  hidePayee();
  selected.value = undefined;
  write.dismiss();
  refunds.clear();
  if (code) revokedError.value = code;
}

watch(() => session?.state.value, (state) => {
  if (state === 'guest') revokeAccess();
});
watch(refunds.error, (code) => {
  if (code && isDeniedCode(code)) {
    hidePayee();
    selected.value = undefined;
  }
});

const manualReady = computed(() => /^[A-Za-z0-9._:-]{1,128}$/.test(manualForm.channel.trim())
  && (!manualForm.succeeded && !manualForm.reference.trim() || validBillingText(manualForm.reference, 256)));

async function submitReview() {
  const order = selected.value;
  if (!order) return;
  revokedError.value = '';
  const body: ReviewInput = { target: order.target, approve: reviewForm.approve, manual: reviewForm.approve && reviewForm.manual };
  const result = await write.run(`review:${order.id}`, body, (value, key) => api.review(order.id, value, key));
  if (result) done(order, result, reviewForm.approve ? 'approved' : 'rejected');
  else if (isDeniedCode(write.error.value)) revokeAccess(write.error.value);
}
async function submitManual() {
  const order = selected.value;
  if (!order || !manualReady.value) return;
  revokedError.value = '';
  const body: ManualInput = { target: order.target, succeeded: manualForm.succeeded, payment_channel: manualForm.channel.trim(), payment_reference: manualForm.reference.trim() };
  const result = await write.run(`manual:${order.id}`, body, (value, key) => api.manualResult(order.id, value, key));
  if (result) done(order, result, manualForm.succeeded ? 'paid' : 'payoutFailed');
  else if (isDeniedCode(write.error.value)) revokeAccess(write.error.value);
}
async function retry() {
  const order = selected.value;
  const result = (await write.retry()) as Order | undefined;
  if (order && result) done(order, result, 'recorded');
  else if (isDeniedCode(write.error.value)) revokeAccess(write.error.value);
}
function done(order: AdminOrder, result: Order, message: string) {
  const updated: AdminOrder = { ...result, target: order.target };
  selected.value = updated;
  success.value = t(`page.billing.refunds.done.${message}`);
  // The row leaves the current filter when its state changed.
  refunds.items.value = refunds.items.value.flatMap((item) => (item.id === order.id ? (updated.state === filter.value ? [updated] : []) : [item]));
}

function paymentReviewed(result: Order, action: PaymentReviewInput['action']) {
  const order = selected.value;
  if (!order) return;
  if (action === 'confirm_late_settled' || action === 'confirm_late_returned') {
    success.value = t(action === 'confirm_late_settled' ? 'page.billing.review.late.settled' : 'page.billing.review.late.returned');
    void refunds.reload();
  } else {
    done(order, result, `review.${action}`);
  }
}

const stateColor: Record<string, string> = { needs_review: 'red', review_query_pending: 'gold', submitted: 'blue', processing: 'gold', awaiting_details: 'orange', awaiting_manual: 'orange', succeeded: 'green', failed: 'red', rejected: 'default' };
const columns = computed(() => [
  { key: 'created', title: t('page.common.createdAt') },
  { key: 'amount', title: t('page.billing.amount') },
  { key: 'state', title: t('page.common.status') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <AdminPage :title="t('page.billing.refunds.title')" :description="t('page.billing.refunds.intro')">
    <Card :bordered="false">
      <Select
        v-if="compactFilter"
        v-model:value="filter"
        class="mb-4 w-full"
        :aria-label="t('page.common.status')"
        :options="stateOptions"
      />
      <Segmented
        v-else
        v-model:value="filter"
        :aria-label="t('page.common.status')"
        class="mb-4 max-w-full overflow-x-auto"
        :options="stateOptions"
      />
      <Alert v-if="revokedError" class="mb-4" type="error" show-icon role="alert" :message="errorText(revokedError)" />
      <LoadState v-if="refunds.items.value.length === 0" :status="refunds.status.value" :error="refunds.error.value" :empty="true" :empty-text="t(filter === 'late_payment' ? 'page.billing.review.late.empty' : 'page.billing.refunds.empty')" @retry="() => { revokedError = ''; refunds.reload(); }" />
      <template v-else>
        <Table :columns="columns" :data-source="refunds.items.value" :pagination="false" row-key="id" size="middle" :scroll="{ x: 720 }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'created'">{{ format.dateTime(record.late_payment?.created_at ?? record.created_at) }}</template>
            <template v-else-if="column.key === 'amount'">{{ record.late_payment ? money.cny(record.late_payment.amount_minor) : money.order(record as AdminOrder) }}</template>
            <template v-else-if="column.key === 'state'"><Tag :color="stateColor[record.late_payment?.state === 'needs_review' ? 'needs_review' : record.state]">{{ t(`page.billing.orderState.${record.late_payment?.state === 'needs_review' ? 'needs_review' : record.state}`) }}</Tag></template>
            <template v-else-if="column.key === 'action'"><Button type="link" size="small" @click="open(record as AdminOrder)">{{ t('page.billing.refunds.handle') }}</Button></template>
          </template>
        </Table>
        <LoadState v-if="refunds.items.value.length && refunds.error.value" status="error" :error="refunds.error.value" @retry="refunds.loadMore()" />
        <div class="mt-4 flex justify-center">
          <Button v-if="refunds.next.value" :loading="refunds.appending.value" @click="refunds.loadMore">{{ t('page.common.loadMore') }}</Button>
        </div>
      </template>
    </Card>

    <Drawer :open="!!selected" :width="compactFilter ? '100%' : 640" :title="drawerTitle" :mask-closable="false" :closable="!paymentReview?.locked" :keyboard="!paymentReview?.locked" destroy-on-close @close="close">
      <div v-if="selected" class="flex flex-col gap-4">
        <Descriptions :column="1" size="small" bordered>
          <DescriptionsItem :label="t('page.billing.orderId')"><code class="break-all">{{ selected.id }}</code></DescriptionsItem>
          <DescriptionsItem :label="t(selected.late_payment ? 'page.billing.review.late.originalState' : 'page.common.status')"><Tag :color="stateColor[selected.late_payment?.original_state ?? selected.state]">{{ t(`page.billing.orderState.${selected.late_payment?.original_state ?? selected.state}`) }}</Tag></DescriptionsItem>
          <template v-if="selected.late_payment">
            <DescriptionsItem :label="t('page.billing.orderKind')">{{ t(`page.billing.kind.${selected.kind}`) }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.review.late.reportedAmount')">{{ money.cny(selected.late_payment.amount_minor) }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.review.late.channelReference')"><code class="break-all"><bdi>{{ selected.late_payment.provider_reference || t('page.common.notProvided') }}</bdi></code></DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.review.late.reportedAt')">{{ format.dateTime(selected.late_payment.created_at) }}</DescriptionsItem>
          </template>
          <DescriptionsItem v-else :label="t('page.billing.amount')">{{ money.order(selected) }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.billing.account')">
            <AccountJumpBar :issuer="selected.target.issuer" :subject="selected.target.subject" />
          </DescriptionsItem>
          <DescriptionsItem :label="t('page.billing.reference')"><code class="break-all">{{ selected.reference || t('page.common.notProvided') }}</code></DescriptionsItem>
          <DescriptionsItem :label="t('page.billing.channel')">{{ selected.channel || t('page.common.notProvided') }}</DescriptionsItem>
          <DescriptionsItem :label="t('page.common.reason')">{{ selected.reason || t('page.common.notProvided') }}</DescriptionsItem>
          <DescriptionsItem v-if="selected.receipt_reference" :label="t('page.billing.refunds.receipt')"><code class="break-all">{{ selected.receipt_reference }}</code></DescriptionsItem>
          <DescriptionsItem v-if="selected.failure_code" :label="t('page.billing.failureCode')"><code>{{ selected.failure_code }}</code></DescriptionsItem>
          <DescriptionsItem :label="t('page.common.createdAt')">{{ format.dateTime(selected.created_at) }}</DescriptionsItem>
        </Descriptions>

        <div v-if="!selected.late_payment" class="flex flex-col gap-2">
          <div><Button :loading="payeeState === 'loading'" @click="showPayee">{{ t('page.billing.refunds.showPayee') }}</Button></div>
          <p class="text-muted-foreground text-sm">{{ t('page.billing.refunds.payeeHint') }}</p>
          <Alert v-if="payeeState === 'missing'" type="info" show-icon :message="t('page.billing.refunds.noPayee')" />
          <Alert v-if="payeeError" type="error" show-icon role="alert" :message="errorText(payeeError)" />
          <Descriptions v-if="payee" :column="1" size="small" bordered :title="t('page.billing.refunds.payee')">
            <DescriptionsItem :label="t('page.billing.refunds.payeeMethod')">{{ payee.method }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.refunds.payeeName')">{{ payee.name }}</DescriptionsItem>
            <DescriptionsItem :label="t('page.billing.refunds.payeeAccount')"><code class="break-all">{{ payee.account }}</code></DescriptionsItem>
          </Descriptions>
        </div>

        <Form v-if="selected.state === 'submitted' && !success" layout="vertical" @submit.prevent="submitReview">
          <FormItem :label="t('page.billing.refunds.decision')">
            <RadioGroup v-model:value="reviewForm.approve" :disabled="locked">
              <Radio :value="true">{{ t('page.billing.refunds.approve') }}</Radio>
              <Radio :value="false">{{ t('page.billing.refunds.reject') }}</Radio>
            </RadioGroup>
          </FormItem>
          <FormItem v-if="reviewForm.approve" :extra="t('page.billing.refunds.manualHint')">
            <Checkbox v-model:checked="reviewForm.manual" :disabled="locked">{{ t('page.billing.refunds.manual') }}</Checkbox>
          </FormItem>
          <Button type="primary" html-type="submit" :danger="!reviewForm.approve" :loading="write.busy.value" :disabled="write.uncertain.value">{{ t(reviewForm.approve ? 'page.billing.refunds.confirmApprove' : 'page.billing.refunds.confirmReject') }}</Button>
        </Form>

        <Form v-else-if="selected.state === 'awaiting_manual' && !success" layout="vertical" @submit.prevent="submitManual">
          <p class="text-muted-foreground text-sm">{{ t('page.billing.refunds.manualIntro') }}</p>
          <FormItem :label="t('page.billing.refunds.payout')">
            <RadioGroup v-model:value="manualForm.succeeded" :disabled="locked">
              <Radio :value="true">{{ t('page.billing.refunds.paid') }}</Radio>
              <Radio :value="false">{{ t('page.billing.refunds.notPaid') }}</Radio>
            </RadioGroup>
          </FormItem>
          <FormItem :label="t('page.billing.refunds.paymentChannel')" required :extra="t('page.billing.refunds.paymentChannelHint')" html-for="refund-payment-channel">
            <AutoComplete
              id="refund-payment-channel"
              v-model:value="manualForm.channel"
              :options="visiblePayoutChannels"
              :disabled="locked"
              autocomplete="off"
              @keydown.esc="stopExpandedSelectEscape"
            />
          </FormItem>
          <FormItem :label="t('page.billing.refunds.paymentReference')" :required="manualForm.succeeded" html-for="refund-payment-reference">
            <Input id="refund-payment-reference" v-model:value="manualForm.reference" :maxlength="256" :disabled="locked" autocomplete="off" />
          </FormItem>
          <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!manualReady || write.uncertain.value">{{ t('page.billing.refunds.record') }}</Button>
        </Form>

        <PaymentReview v-else-if="(selected.late_payment?.state === 'needs_review' || selected.state === 'needs_review') && !success" :key="selected.id" ref="paymentReview" :order="selected" :target="selected.target" :late-payment="selected.late_payment" @done="paymentReviewed" @denied="revokeAccess" />

        <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" :success="success" @retry="retry" />
      </div>
    </Drawer>
  </AdminPage>
</template>
