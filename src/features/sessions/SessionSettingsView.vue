<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/session';
import type { UserMatch } from '#/features/information-query/api';

import {
  computed,
  getCurrentInstance,
  inject,
  onMounted,
  ref,
  shallowRef,
  watch,
} from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Form, FormItem } from 'ant-design-vue';

import { userFromJump } from '#/features/information-query/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { parseAccountIdentifier, useAccountJump } from '#/shared/account-jump';
import { ApiError, isDeniedCode } from '#/shared/api/errors';
import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { sessionKey, useHttp } from '#/shared/session';
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';

import { sessionSchemas } from '#/shared/api/schemas/session';
import PhoneAdmissionPolicy from './PhoneAdmissionPolicy.vue';
import SessionLifetimePolicy from './SessionLifetimePolicy.vue';

const { t } = useI18n();
const format = useFormat();
const http = useHttp();
const accountJump = useAccountJump();
const errorText = useErrorText();
const session = getCurrentInstance()
  ? inject(sessionKey, undefined)
  : undefined;
const write = useMutation();

const parsePolicy = parseSchema<components['schemas']['SessionPolicy']>(
  sessionSchemas,
  'SessionPolicy',
);
const parseResult = parseSchema<components['schemas']['SessionMutationResult']>(
  sessionSchemas,
  'SessionMutationResult',
);

const interval = ref<number | null>(null);
const grace = ref<number | null>(null);
const validPolicy = computed(() =>
  interval.value !== null && Number.isSafeInteger(interval.value) && interval.value >= 5 && interval.value <= 240 &&
  grace.value !== null && Number.isSafeInteger(grace.value) && grace.value >= 0 && grace.value <= 240,
);
const currentPolicy = shallowRef<components['schemas']['SessionPolicy']>();
const stale = ref(false);
const comparing = ref(false);
const person = shallowRef<UserMatch>();
const subject = computed(() => person.value ? parseAccountIdentifier(person.value.account).subject : '');
const confirmed = ref(false);
// Confirmation belongs to the exact account the administrator checked.
watch(
  person,
  () => {
    if (!write.uncertain.value) confirmed.value = false;
  },
  { flush: 'sync' },
);

const policyLoad = useScopedQuery(
  (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "sessions", "SessionSettingsView", "policyLoad"], (signal) => http.json('/api/v1/admin/session-policy', parsePolicy, { signal }),
  { onDenied: clearSensitive },
);
const message = ref('');
let pendingKind: 'revoke' | 'save' | undefined;

const busy = computed(() => policyLoad.status.value === 'loading' || write.busy.value);
const locked = computed(() => busy.value || write.uncertain.value);
const activeError = computed(() => write.error.value || policyLoad.error.value);

useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  const saved = currentPolicy.value;
  const edited = saved && (interval.value !== saved.interval_minutes || grace.value !== saved.grace_minutes);
  return busy.value || edited ? t('page.common.leaveUnsaved') : '';
});

function clearSensitive() {
  policyLoad.clear();
  currentPolicy.value = undefined;
  stale.value = false;
  comparing.value = false;
  interval.value = null;
  grace.value = null;
  person.value = undefined;
  message.value = '';
  confirmed.value = false;
}

watch(
  () => session?.state.value,
  (state) => {
    if (state === 'guest') clearSensitive();
  },
);

async function load() {
  if (locked.value) return;
  write.dismiss();
  message.value = '';
  await policyLoad.reload();
  const policy = policyLoad.data.value;
  if (!policy) return;
  comparing.value = stale.value || comparing.value;
  stale.value = false;
  currentPolicy.value = policy;
  if (!comparing.value) {
    interval.value = policy.interval_minutes;
    grace.value = policy.grace_minutes;
  }
}

function applyOutcome(kind: 'revoke' | 'save', result: unknown) {
  if (kind === 'save') {
    const policy = result as components['schemas']['SessionPolicy'];
    currentPolicy.value = policy;
    comparing.value = false;
    message.value = 'saved';
    return;
  }
  message.value = 'revoked';
  confirmed.value = false;
}

async function save() {
  if (locked.value || !currentPolicy.value || stale.value || !validPolicy.value || interval.value === null || grace.value === null) return;
  policyLoad.clear();
  message.value = '';
  pendingKind = 'save';
  const body: components['schemas']['SessionPolicyUpdate'] = {
    interval_minutes: interval.value,
    grace_minutes: grace.value,
    expected_version: currentPolicy.value.version,
  };
  const policy = await write.run('session-policy', body, (frozen, key) =>
    http.json('/api/v1/admin/session-policy', parsePolicy, {
      method: 'PUT',
      body: frozen,
      key,
    }),
  );
  if (policy) {
    pendingKind = undefined;
    applyOutcome('save', policy);
  } else if (!write.uncertain.value) {
    pendingKind = undefined;
    if (isDeniedCode(write.error.value)) clearSensitive();
    if (write.error.value === 'session_policy_conflict') stale.value = true;
  }
}

async function revoke() {
  if (locked.value || !confirmed.value || !subject.value.trim()) return;
  policyLoad.clear();
  message.value = '';
  pendingKind = 'revoke';
  const body: components['schemas']['ForceLogout'] = {
    subject: subject.value.trim(),
  };
  const outcome = await write.run(
    `session-revoke:${body.subject}`,
    body,
    async (frozen, key) => {
      const res = await http.json(
        '/api/v1/admin/sessions/revoke',
        parseResult,
        { method: 'POST', body: frozen, key },
      );
      if (!res.success) throw new ApiError('unavailable');
      return res;
    },
  );
  if (outcome) {
    pendingKind = undefined;
    applyOutcome('revoke', outcome);
  } else if (!write.uncertain.value) {
    pendingKind = undefined;
    if (isDeniedCode(write.error.value)) clearSensitive();
  }
}

async function retryWrite() {
  const kind = pendingKind;
  const outcome = await write.retry();
  if (outcome && kind) {
    pendingKind = undefined;
    applyOutcome(kind, outcome);
  } else if (!write.uncertain.value) {
    pendingKind = undefined;
    if (isDeniedCode(write.error.value)) clearSensitive();
    if (kind === 'save' && write.error.value === 'session_policy_conflict') stale.value = true;
  }
}

onMounted(() => {
  const jumped = accountJump.consume('sessions');
  if (jumped) {
    person.value = userFromJump(jumped);
    confirmed.value = false;
  }
  void load();
});
</script>

<template>
  <AdminPage :title="t('page.sessionPolicy.title')" :description="t('page.sessionPolicy.description')">
    <div class="flex max-w-2xl flex-col gap-4" :aria-busy="busy">
      <p v-if="busy" role="status">{{ t('page.sessionPolicy.loading') }}</p>
      <Alert
        v-if="write.uncertain.value" type="warning" show-icon role="alert" :message="t('page.common.uncertain')"
      >
        <template #action>
          <Button size="small" :disabled="busy" @click="retryWrite">{{ t('page.common.retryOriginal') }}</Button>
        </template>
      </Alert>
      <Alert
        v-else-if="activeError"
        type="error"
        show-icon
        role="alert"
        :message="activeError === 'session_policy_conflict' ? t('page.sessionPolicy.conflict') : errorText(activeError)"
      >
        <template #action>
          <Button size="small" :disabled="locked" @click="load">{{ t('page.sessionPolicy.reload') }}</Button>
        </template>
      </Alert>
      <Alert v-if="message && !busy" type="success" role="status" :message="t(`page.sessionPolicy.${message}`)" />
      <Card :bordered="false">
        <Alert
          v-if="comparing && currentPolicy"
          class="mb-4"
          type="info"
          show-icon
          role="status"
          :message="t('page.sessionPolicy.currentPolicy')"
        >
          <template #description>
            <dl class="grid grid-cols-[1fr_auto] gap-x-3">
              <dt>{{ t('page.sessionPolicy.interval') }}</dt>
              <dd>{{ format.number(currentPolicy.interval_minutes) }}</dd>
              <dt>{{ t('page.sessionPolicy.grace') }}</dt>
              <dd>{{ format.number(currentPolicy.grace_minutes) }}</dd>
            </dl>
          </template>
        </Alert>
        <Form layout="vertical" @submit.prevent="save">
          <FormItem :label="t('page.sessionPolicy.interval')" required html-for="session-review">
            <NumericDraft
              id="session-review"
              v-model:value="interval"
              :before="currentPolicy?.interval_minutes"
              :minimum="5"
              :maximum="240"
              :disabled="locked || !currentPolicy"
              class="w-full"
            />
          </FormItem>
          <FormItem :label="t('page.sessionPolicy.grace')" required html-for="session-grace">
            <NumericDraft
              id="session-grace"
              v-model:value="grace"
              :before="currentPolicy?.grace_minutes"
              :minimum="0"
              :maximum="240"
              :disabled="locked || !currentPolicy"
              class="w-full"
            />
          </FormItem>
          <Button type="primary" html-type="submit" :loading="write.busy.value && pendingKind === 'save'" :disabled="locked || !currentPolicy || stale || !validPolicy">
            {{ t('page.sessionPolicy.save') }}
          </Button>
        </Form>
      </Card>
      <SessionLifetimePolicy />
      <PhoneAdmissionPolicy />
      <Card :bordered="false" :title="t('page.sessionPolicy.forceTitle')">
        <Form layout="vertical" @submit.prevent="revoke">
          <FormItem :label="t('page.userSearch.query')" required html-for="session-subject">
            <UserSearch v-model="person" selector input-id="session-subject" :label="t('page.userSearch.query')" :disabled="locked || !currentPolicy" />
          </FormItem>
          <FormItem>
            <Checkbox v-model:checked="confirmed" :disabled="locked || !currentPolicy || !subject">
              {{ t('page.sessionPolicy.confirm') }}
            </Checkbox>
          </FormItem>
          <Button danger html-type="submit" :loading="write.busy.value && pendingKind === 'revoke'" :disabled="locked || !currentPolicy || !confirmed || !subject.trim()">
            {{ t('page.sessionPolicy.force') }}
          </Button>
        </Form>
      </Card>
    </div>
  </AdminPage>
</template>
