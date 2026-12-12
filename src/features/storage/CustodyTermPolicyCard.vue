<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { Duration } from './duration';

import type { components } from '@stuhelper/sdk/generated/storage';

import { computed, inject, onMounted, onScopeDispose, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Select } from 'ant-design-vue';

import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { sessionKey, useHttp } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { storageSchemas } from '#/shared/api/schemas/storage';
import { factors, durationSeconds, durationUnits, splitDuration } from './duration';
const _instanceId = useId();

type Policy = components['schemas']['CustodyTermPolicy'];
type Update = components['schemas']['CustodyTermPolicyUpdate'];

const emit = defineEmits<{ access: [allowed: boolean] }>();

const endpoint = '/api/v1/storage/custody/operations/policy';
const parse = parseSchema<Policy>(storageSchemas, 'CustodyTermPolicy');
const { locale, t } = useI18n();
const http = useHttp();
const session = inject(sessionKey, undefined);
const current = shallowRef<Policy>();
const draft = ref<Duration>();
const conflicted = ref(false);
const revoked = ref(false);
const saved = ref(false);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "storage", "CustodyTermPolicyCard", "load", _instanceId], (signal) => http.json(endpoint, parse, { signal }), { onDenied: clear });
const write = useMutation({ onDenied: clear });
const units = computed(() => durationUnits.map((value) => ({ value, label: t(`contributionPolicy.${value}`) })));
const locked = computed(() => write.busy.value || write.uncertain.value || load.status.value === 'loading');
const seconds = computed(() => draft.value ? durationSeconds(draft.value) : 0);
const dirty = computed(() => !!current.value && seconds.value !== current.value.max_term_seconds);
const valid = computed(() => !!current.value && Number.isInteger(seconds.value) &&
  seconds.value >= 3600 && seconds.value <= current.value.hard_max_term_seconds);
useLeaveGuard(() => write.uncertain.value ? t('page.common.leaveUncertain') :
  (dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : ''));

function durationLabel(value: number) {
  const duration = splitDuration(value);
  return new Intl.NumberFormat(locale.value, {
    style: 'unit', unit: duration.unit.slice(0, -1), unitDisplay: 'long',
  }).format(duration.amount ?? 0);
}

function clear() {
  load.clear();
  current.value = undefined;
  draft.value = undefined;
  saved.value = false;
  revoked.value = true;
  emit('access', false);
}

function adopt(policy: Policy) {
  current.value = policy;
  draft.value = splitDuration(policy.max_term_seconds);
  conflicted.value = false;
}

async function refresh(keepDraft = false) {
  const previous = keepDraft ? draft.value : undefined;
  await load.reload();
  const policy = load.data.value;
  if (revoked.value || !policy) return;
  adopt(policy);
  emit('access', true);
  if (previous) {
    draft.value = previous;
    conflicted.value = true;
  }
  write.dismiss();
}

async function handleResult(policy?: Policy) {
  if (revoked.value) return;
  if (policy) {
    adopt(policy);
    saved.value = true;
  } else if (write.error.value === 'conflict') {
    await refresh(true);
  }
}

async function save() {
  if (!current.value || !dirty.value || !valid.value || locked.value || write.error.value === 'conflict') return;
  saved.value = false;
  const body: Update = { expected_revision: current.value.revision, max_term_seconds: seconds.value };
  const result = await write.run(`custody-term:${body.expected_revision}`, body, (value, key) =>
    http.json(endpoint, parse, { method: 'PUT', body: value, key }));
  await handleResult(result);
}

async function retry() {
  await handleResult(await write.retry() as Policy | undefined);
}

onMounted(() => refresh());
onScopeDispose(() => emit('access', false));
watch(() => session?.state.value, (state) => {
  if (state === 'guest') clear();
});
</script>

<template>
  <Card v-if="!revoked" :title="t('page.custodyTermPolicy.title')">
    <LoadState v-if="!draft || load.status.value === 'error'" :status="load.status.value" :error="load.error.value" @retry="refresh(!!draft)" />
    <Form v-if="draft && current" layout="vertical" @submit.prevent="save">
      <p class="mb-2 text-sm text-muted-foreground">{{ t('page.custodyTermPolicy.help') }}</p>
      <p id="custody-term-current" class="mb-3 text-sm">{{ t('page.custodyTermPolicy.current', { value: durationLabel(current.max_term_seconds) }) }}</p>
      <Alert v-if="conflicted" class="mb-3" type="info" show-icon :message="t('page.custodyTermPolicy.conflict')" />
      <MutationAlert
        class="mb-3" :busy="write.busy.value" :uncertain="write.uncertain.value" :error="write.error.value"
        :success="saved ? t('page.common.saved') : undefined" @retry="retry"
      />
      <FormItem
        :label="t('page.custodyTermPolicy.maximum')" html-for="custody-term-limit"
        :extra="t('page.custodyTermPolicy.deploymentLimit', { value: durationLabel(current.hard_max_term_seconds) })"
        :help="!valid ? t('page.custodyTermPolicy.invalid') : undefined" :validate-status="!valid ? 'error' : undefined"
      >
        <div class="flex flex-wrap gap-2">
          <NumericDraft :before="current.max_term_seconds / factors[draft.unit]" :maximum="Math.floor(current.hard_max_term_seconds / factors[draft.unit])" id="custody-term-limit" v-model:value="draft.amount" :minimum="Math.ceil(3600 / factors[draft.unit])" :disabled="locked" class="w-28" />
          <Select v-model:value="draft.unit" :options="units" :aria-label="t('contributionPolicy.timeUnit')" :disabled="locked" class="w-36 max-w-full" />
        </div>
      </FormItem>
      <Button type="primary" html-type="submit" :disabled="locked || !dirty || !valid || write.error.value === 'conflict'">{{ t('page.common.save') }}</Button>
    </Form>
  </Card>
</template>
