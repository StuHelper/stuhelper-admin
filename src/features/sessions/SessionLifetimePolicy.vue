<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { components } from '@stuhelper/sdk/generated/session';

import { computed, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Select } from 'ant-design-vue';

import { isDeniedCode } from '#/shared/api/errors';
import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useHttp, useSession } from '#/shared/session';
import { useErrorText } from '#/shared/ui/messages';

import { sessionSchemas } from '#/shared/api/schemas/session';
const _instanceId = useId();

type Policy = components['schemas']['SessionLifetimePolicy'];
type Update = components['schemas']['SessionLifetimePolicyUpdate'];
type Unit = 'day' | 'hour' | 'minute' | 'second';

const units: Record<Unit, number> = { day: 86_400, hour: 3600, minute: 60, second: 1 };
const unitKeys: Unit[] = ['day', 'hour', 'minute', 'second'];
const policyPath = '/api/v1/admin/session-lifetime-policy';
const year = 31_536_000;
const parsePolicy = parseSchema<Policy>(sessionSchemas, 'SessionLifetimePolicy');
const { t } = useI18n();
const http = useHttp();
const session = useSession();
const errorText = useErrorText();
const show = ref(false);
const current = shallowRef<Policy>();
const idleAmount = ref<number>();
const absoluteAmount = ref<number>();
const retention = ref<number>();
const idleUnit = ref<Unit>('day');
const absoluteUnit = ref<Unit>('day');

const options = computed(() => unitKeys.map((unit) => ({
  label: t(`page.sessionLifetime.${unit}`), value: unit,
})));
const idle = computed(() => (idleAmount.value ?? 0) * units[idleUnit.value]);
const absolute = computed(() => (absoluteAmount.value ?? 0) * units[absoluteUnit.value]);
const dirty = computed(() => current.value && (
  current.value.idle_seconds !== idle.value ||
  current.value.absolute_seconds !== absolute.value ||
  current.value.audit_retention_months !== retention.value
));
const valid = computed(() =>
  Number.isSafeInteger(idleAmount.value) && Number.isSafeInteger(absoluteAmount.value) &&
  Number.isInteger(idle.value) && idle.value >= 60 && idle.value <= absolute.value &&
  Number.isInteger(absolute.value) && absolute.value <= year &&
  retention.value !== undefined && Number.isInteger(retention.value) &&
  retention.value >= 1 && retention.value <= 120,
);
const saved = ref(false);
const stale = ref(false);
const read = useScopedQuery(
  (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "sessions", "SessionLifetimePolicy", "read", _instanceId], (signal) => http.json(policyPath, parsePolicy, { signal }),
  { onDenied: clearValues },
);
const write = useMutation({ onDenied: clearValues });
const busy = computed(() => write.busy.value || read.status.value === 'loading');
const locked = computed(() => busy.value || write.uncertain.value);
const activeError = computed(() => write.error.value || read.error.value);

watch(() => session.state.value, (state) => {
  if (state === 'guest') {
    read.clear();
    clearValues();
  }
});

useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

function numberValue(value: unknown) {
  return typeof value === 'number' ? value : undefined;
}

function clearValues() {
  current.value = undefined;
  saved.value = false;
  stale.value = false;
  idleAmount.value = undefined;
  absoluteAmount.value = undefined;
  retention.value = undefined;
}

function apply(policy: Policy) {
  current.value = policy;
  idleUnit.value = unitKeys.find((unit) => policy.idle_seconds % units[unit] === 0) ?? 'second';
  absoluteUnit.value = unitKeys.find((unit) => policy.absolute_seconds % units[unit] === 0) ?? 'second';
  idleAmount.value = policy.idle_seconds / units[idleUnit.value];
  absoluteAmount.value = policy.absolute_seconds / units[absoluteUnit.value];
  retention.value = policy.audit_retention_months;
}

async function load() {
  if (locked.value) return;
  saved.value = false;
  write.dismiss();
  await read.reload();
  const next = read.data.value;
  if (next) {
    apply(next);
    stale.value = false;
  }
}

function configure() {
  show.value = true;
  void load();
}

function finish(result: unknown) {
  if (result) {
    apply(result as Policy);
    saved.value = true;
    stale.value = false;
  } else if (write.error.value === 'session_policy_conflict') {
    stale.value = true;
  } else if (isDeniedCode(write.error.value)) {
    clearValues();
  }
}

async function publish() {
  if (locked.value || !current.value || !dirty.value || !valid.value || stale.value || retention.value === undefined) return;
  saved.value = false;
  const body: Update = {
    idle_seconds: idle.value,
    absolute_seconds: absolute.value,
    audit_retention_months: retention.value,
    expected_version: current.value.version,
  };
  const result = await write.run('session-lifetime-policy', body, (frozen, key) =>
    http.json(policyPath, parsePolicy, { method: 'PUT', body: frozen, key }),
  );
  finish(result);
}

async function retry() {
  finish(await write.retry());
}
</script>

<template>
  <Card :bordered="false" :title="t('page.sessionLifetime.title')">
    <Button v-if="!show" aria-controls="session-lifetime-form" @click="configure">
      {{ t('page.sessionLifetime.configure') }}
    </Button>
    <section v-else id="session-lifetime-form" :aria-busy="busy" class="flex flex-col gap-3">
      <p v-if="read.status.value === 'loading'" role="status">{{ t('page.sessionPolicy.loading') }}</p>
      <Alert v-if="activeError" type="error" show-icon :message="stale ? t('page.sessionLifetime.conflict') : errorText(activeError)">
        <template v-if="!locked" #action>
          <Button size="small" @click="load">{{ t('page.sessionPolicy.reload') }}</Button>
        </template>
      </Alert>
      <Button v-if="write.uncertain.value" :loading="write.busy.value" @click="retry">
        {{ t('page.sessionLifetime.retry') }}
      </Button>
      <Alert v-if="saved && !dirty" type="success" role="status" :message="t('page.sessionLifetime.saved')" />
      <form v-if="current" class="flex flex-col items-start gap-4" @submit.prevent="publish">
        <div class="flex w-full max-w-sm flex-col gap-1">
          <label for="session-idle-duration">{{ t('page.sessionLifetime.idle') }}</label>
          <div class="grid grid-cols-2 gap-2">
            <NumericDraft :before="current.idle_seconds / units[idleUnit]"
              id="session-idle-duration"
              :value="idleAmount"
              :minimum="Math.ceil(60 / units[idleUnit])"
              :maximum="Math.floor(year / units[idleUnit])"
              :disabled="locked"
              style="width: 100%"
              @update:value="(value) => (idleAmount = numberValue(value))"
            />
            <Select
              v-model:value="idleUnit"
              :aria-label="t('page.sessionLifetime.idleUnit')"
              :options="options"
              :disabled="locked"
            />
          </div>
        </div>
        <div class="flex w-full max-w-sm flex-col gap-1">
          <label for="session-absolute-duration">{{ t('page.sessionLifetime.absolute') }}</label>
          <div class="grid grid-cols-2 gap-2">
            <NumericDraft :before="current.absolute_seconds / units[absoluteUnit]"
              id="session-absolute-duration"
              :value="absoluteAmount"
              :minimum="Math.ceil(60 / units[absoluteUnit])"
              :maximum="Math.floor(year / units[absoluteUnit])"
              :disabled="locked"
              style="width: 100%"
              @update:value="(value) => (absoluteAmount = numberValue(value))"
            />
            <Select
              v-model:value="absoluteUnit"
              :aria-label="t('page.sessionLifetime.absoluteUnit')"
              :options="options"
              :disabled="locked"
            />
          </div>
        </div>
        <div class="flex w-full max-w-sm flex-col gap-1">
          <label for="session-audit-retention">{{ t('page.sessionLifetime.retention') }}</label>
          <NumericDraft :before="current.audit_retention_months"
            id="session-audit-retention"
            :value="retention"
            :minimum="1"
            :maximum="120"
            :disabled="locked"
            style="width: 100%"
            @update:value="(value) => (retention = numberValue(value))"
          />
        </div>
        <Alert v-if="dirty && !valid" class="mb-3" type="warning" :message="t('page.sessionLifetime.bounds')" />
        <Alert
v-else-if="dirty && (idle < current.idle_seconds || absolute < current.absolute_seconds || (retention ?? 0) < current.audit_retention_months)"
          class="mb-3" type="warning" :message="t('page.sessionLifetime.impact')"
/>
        <Button
type="primary" html-type="submit" :loading="write.busy.value"
          :disabled="locked || stale || !dirty || !valid"
>
          {{ t('page.sessionLifetime.save') }}
        </Button>
      </form>
    </section>
  </Card>
</template>
