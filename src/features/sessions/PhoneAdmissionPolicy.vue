<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { components } from '@stuhelper/sdk/generated/session';

import { computed, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card } from 'ant-design-vue';

import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useHttp, useSession } from '#/shared/session';
import { useErrorText } from '#/shared/ui/messages';

import { sessionSchemas } from '#/shared/api/schemas/session';
const _instanceId = useId();

type Policy = components['schemas']['PhoneAdmissionPolicy'];
type Settings = components['schemas']['PhoneAdmissionSettings'];
type Update = components['schemas']['PhoneAdmissionPolicyUpdate'];
type Field = keyof Settings;

const fields: Array<{ key: Field; label: string }> = [
  { key: 'reauthenticate_seconds', label: 'recent' },
  { key: 'number_interval_seconds', label: 'cooldown' },
  { key: 'number_hourly', label: 'number' },
  { key: 'account_hourly', label: 'account' },
  { key: 'global_hourly', label: 'site' },
];
const { t } = useI18n();
const format = useFormat();
const session = useSession();
const http = useHttp();
const errorText = useErrorText();
const endpoint = '/api/v1/admin/phone-admission-policy';
const parse = parseSchema<Policy>(sessionSchemas, 'PhoneAdmissionPolicy');

const expanded = ref(false);
const current = shallowRef<Policy>();
const draft = ref<Partial<Settings>>({});
const saved = ref(false);
const stale = ref(false);
const comparing = ref(false);

function clearPolicy() {
  current.value = undefined;
  draft.value = {};
  comparing.value = false;
  saved.value = false;
  stale.value = false;
}

const read = useScopedQuery(
  (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "sessions", "PhoneAdmissionPolicy", "read", _instanceId], (signal) => http.json(endpoint, parse, { signal }),
  { onDenied: clearPolicy },
);
const write = useMutation({ onDenied: clearPolicy });
const busy = computed(() => read.status.value === 'loading' || write.busy.value);
const locked = computed(() => busy.value || write.uncertain.value);
const error = computed(() => {
  const code = write.error.value || read.error.value;
  if (code === 'session_policy_conflict') return t('page.sessionLifetime.conflict');
  if (code === 'phone_policy_boundary') return t('page.phoneAdmission.boundary');
  return code ? errorText(code) : '';
});
const changedFields = computed(() => {
  const effective = current.value?.effective;
  return effective ? fields.filter(({ key }) => draft.value[key] !== effective[key]) : [];
});
const dirty = computed(() => changedFields.value.length > 0);

function minValue(key: Field, limits: Settings) {
  return key === 'number_interval_seconds' ? limits[key] : 1;
}

function maxValue(key: Field, limits: Settings) {
  return key === 'number_interval_seconds' ? 3600 : limits[key];
}

const validSettings = computed(() => {
  if (!current.value) return undefined;
  const limits = current.value.deployment_limits;
  const settings = { ...current.value.effective };
  for (const { key } of fields) {
    const value = draft.value[key];
    if (value === undefined || !Number.isSafeInteger(value) || value < minValue(key, limits) || value > maxValue(key, limits)) return undefined;
    settings[key] = value;
  }
  return settings;
});

watch(() => session.state.value, (state) => {
  if (state === 'guest') {
    read.clear();
    clearPolicy();
  }
});

useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

function apply(policy: Policy, editorFields: Field[] = []) {
  const refreshed: Partial<Settings> = { ...policy.effective };
  for (const key of editorFields) refreshed[key] = draft.value[key];
  current.value = policy;
  draft.value = refreshed;
  stale.value = false;
  comparing.value = editorFields.length > 0;
}

async function load() {
  const editorFields = stale.value ? changedFields.value.map(({ key }) => key) : [];
  expanded.value = true;
  saved.value = false;
  write.dismiss();
  await read.reload();
  if (read.data.value) apply(read.data.value, editorFields);
}

function finish(policy: unknown) {
  if (policy) {
    apply(policy as Policy);
    saved.value = true;
  } else if (write.error.value === 'session_policy_conflict' || write.error.value === 'phone_policy_boundary') {
    stale.value = true;
  }
}

async function publish() {
  if (!current.value || locked.value || stale.value || !dirty.value || !validSettings.value) return;
  saved.value = false;
  const body: Update = { settings: validSettings.value, expected_version: current.value.version };
  finish(await write.run('phone-admission-policy', body, (frozen, key) =>
    http.json(endpoint, parse, { method: 'PUT', body: frozen, key }),
  ));
}

async function retry() {
  finish(await write.retry());
}

function setField(key: Field, value: unknown) {
  draft.value[key] = typeof value === 'number' ? value : undefined;
}
</script>

<template>
  <Card :bordered="false" :title="t('page.phoneAdmission.title')">
    <Button v-if="!expanded" aria-controls="phone-admission-form" @click="load">
      {{ t('page.phoneAdmission.open') }}
    </Button>
    <section v-else id="phone-admission-form" :aria-busy="busy" class="flex flex-col gap-3">
      <p v-if="read.status.value === 'loading'" role="status">{{ t('page.sessionPolicy.loading') }}</p>
      <Alert v-if="error" type="error" show-icon :message="error">
        <template v-if="!locked" #action>
          <Button size="small" @click="load">{{ t('page.sessionPolicy.reload') }}</Button>
        </template>
      </Alert>
      <Button v-if="write.uncertain.value" class="self-start" :loading="write.busy.value" @click="retry">
        {{ t('page.phoneAdmission.retry') }}
      </Button>
      <Alert v-if="saved && !dirty" type="success" role="status" :message="t('page.phoneAdmission.saved')" />
      <Alert v-if="current && comparing && dirty" type="info" role="status" :message="t('page.sessionPolicy.currentPolicy')">
        <template #description>
          <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
            <template v-for="field in changedFields" :key="field.key">
              <dt>{{ t(`page.phoneAdmission.${field.label}`) }}</dt>
              <dd>{{ format.number(current.effective[field.key]) }}</dd>
            </template>
          </dl>
        </template>
      </Alert>
      <form v-if="current" class="flex flex-col items-start gap-4" @submit.prevent="publish">
        <p>{{ t('page.phoneAdmission.settingsHelp') }}</p>
        <div class="grid w-full grid-cols-1 gap-4 sm:grid-cols-2">
          <div v-for="field in fields" :key="field.key" class="flex flex-col gap-1">
            <label :for="`phone-policy-${field.key}`">{{ t(`page.phoneAdmission.${field.label}`) }}</label>
            <NumericDraft :before="current.effective[field.key]"
              :id="`phone-policy-${field.key}`"
              :aria-describedby="`phone-policy-limit-${field.key}`"
              :value="draft[field.key]"
              :minimum="minValue(field.key, current.deployment_limits)"
              :maximum="maxValue(field.key, current.deployment_limits)"

              :disabled="locked"
              style="width: 100%"
              @update:value="(value) => setField(field.key, value)"
            />
            <span :id="`phone-policy-limit-${field.key}`" class="text-xs text-muted-foreground">
              {{ t('page.phoneAdmission.range', {
                low: format.number(minValue(field.key, current.deployment_limits)),
                high: format.number(maxValue(field.key, current.deployment_limits)),
              }) }}
            </span>
          </div>
        </div>
        <Button type="primary" html-type="submit" :disabled="locked || stale || !dirty || !validSettings" :loading="write.busy.value">
          {{ t('page.phoneAdmission.save') }}
        </Button>
      </form>
    </section>
  </Card>
</template>
