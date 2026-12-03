<script setup lang="ts">
import type { LatePayment, Order, PaymentReviewInput, Target } from './api';

import { computed, reactive } from 'vue';

import { useI18n } from '@vben/locales';

import { Button, Form, FormItem, Input, Radio, RadioGroup, Textarea } from 'ant-design-vue';

import { useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useBillingAdmin, validBillingText } from './api';

type Action = PaymentReviewInput['action'];
const props = defineProps<{ latePayment?: LatePayment; order: Pick<Order, 'id' | 'kind'>; target: Target; }>();
const emit = defineEmits<{
  denied: [code: string];
  done: [order: Order, action: Action];
}>();
const pendingActions = ['retry_query', 'confirm_succeeded', 'confirm_failed'] as const satisfies readonly Action[];
const lateActions = ['confirm_late_settled', 'confirm_late_returned'] as const satisfies readonly Action[];
const { t } = useI18n();
const api = useBillingAdmin();
const form = reactive<{ action?: Action; evidence: string; providerReference: string; reason: string; }>({
  action: props.latePayment ? undefined : 'retry_query',
  reason: '',
  evidence: '',
  providerReference: '',
});
const write = useMutation({ onDenied: (cause) => emit('denied', cause.code) });
const locked = computed(() => write.busy.value || write.uncertain.value);
defineExpose({ locked });
const actions = computed(() => props.latePayment ? lateActions : pendingActions);
const canProvideReference = computed(() => props.order.kind === 'topup'
  && props.latePayment?.provider_reference === '' && form.action === 'confirm_late_settled');
const providerReference = computed(() => canProvideReference.value ? form.providerReference.trim() : '');
const ready = computed(() => !!form.action && validBillingText(form.reason, 1000) && validBillingText(form.evidence, 256)
  && (!providerReference.value || validBillingText(providerReference.value, 256)));
useLeaveGuard(() => (write.uncertain.value ? t('page.common.leaveUncertain') : (form.reason.trim() || form.evidence.trim() || form.providerReference.trim() ? t('page.common.leaveUnsaved') : '')));

async function submit() {
  if (!ready.value || !form.action) return;
  const body: PaymentReviewInput = {
    action: form.action,
    evidence_reference: form.evidence.trim(),
    reason: form.reason.trim(),
    target: props.target,
    ...(providerReference.value ? { provider_reference: providerReference.value } : {}),
  };
  const id = props.order.id;
  const result = await write.run(`payment-review:${id}`, body, (value, key) => api.paymentReview(id, value, key));
  if (result) emit('done', result, body.action);
}
async function retry() {
  const action = form.action;
  const result = (await write.retry()) as Order | undefined;
  if (result && action) emit('done', result, action);
}
</script>

<template>
  <Form layout="vertical" @submit.prevent="submit">
    <p class="text-muted-foreground text-sm">{{ t(latePayment ? 'page.billing.review.late.intro' : 'page.billing.review.intro') }}</p>
    <FormItem :label="t('page.billing.review.action')">
      <RadioGroup v-model:value="form.action" :disabled="locked">
        <Radio v-for="action in actions" :key="action" :value="action">{{ t(`page.billing.review.${latePayment ? 'late.' : ''}${action}`) }}</Radio>
      </RadioGroup>
    </FormItem>
    <FormItem :label="t('page.billing.review.evidence')" required :extra="t('page.billing.review.evidenceHint')" html-for="billing-review-evidence">
      <Input id="billing-review-evidence" v-model:value="form.evidence" :maxlength="256" :disabled="locked" autocomplete="off" />
    </FormItem>
    <FormItem :label="t('page.common.reason')" required html-for="billing-review-reason">
      <Textarea id="billing-review-reason" v-model:value="form.reason" :rows="2" :maxlength="1000" :disabled="locked" />
    </FormItem>
    <FormItem v-if="canProvideReference" :label="t('page.billing.review.late.channelReference')" html-for="billing-review-provider-reference">
      <Input id="billing-review-provider-reference" v-model:value="form.providerReference" :maxlength="256" :disabled="locked" autocomplete="off" />
    </FormItem>
    <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" @retry="retry" />
    <Button class="mt-3" type="primary" html-type="submit" :danger="form.action === 'confirm_failed'" :loading="write.busy.value" :disabled="!ready || write.uncertain.value">{{ t(latePayment ? 'page.billing.review.late.submit' : 'page.billing.review.submit') }}</Button>
  </Form>
</template>
