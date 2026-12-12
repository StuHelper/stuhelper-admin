<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/notifications';

import {
  computed,
  inject,
  onMounted,
  reactive,
  ref,
  shallowRef,
  watch,
} from 'vue';

import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Card,
  Form,
  FormItem,
  InputNumber,
  Select,
  Spin,
} from 'ant-design-vue';

import { safeParse } from 'valibot';

import { createFormatters } from '#/locales/formatting';
import { parseWith } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { sessionKey, useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';

import { s_NotificationSettings as schema } from '#/shared/api/schemas/notifications';

type Settings = components['schemas']['NotificationSettings'];
type SettingsField = Exclude<keyof Settings, 'revision'>;
type DurationUnit = 'days' | 'hours' | 'minutes' | 'seconds';
interface Duration {
  unit: DurationUnit;
  value?: number;
}

const { locale, t } = useI18n();
const http = useHttp();
const session = inject(sessionKey, undefined);
const errorText = useErrorText();
const url = '/api/v1/notifications/admin/settings';
const parse = parseWith<Settings>(schema);
const fields = [
  { key: 'read_retention_seconds', label: 'notificationSettings.readRetention' },
  { key: 'unread_retention_seconds', label: 'notificationSettings.unreadRetention' },
  { key: 'aggregation_seconds', label: 'notificationSettings.aggregation' },
] as const;

const units: Record<DurationUnit, number> = {
  days: 86_400,
  hours: 3600,
  minutes: 60,
  seconds: 1,
};
const unitLabels: Record<DurationUnit, string> = {
  days: 'notificationSettings.days',
  hours: 'notificationSettings.hours',
  minutes: 'notificationSettings.minutes',
  seconds: 'notificationSettings.seconds',
};
const unitOrder: DurationUnit[] = ['days', 'hours', 'minutes', 'seconds'];
const unitOptions = computed(() =>
  unitOrder.map((value) => ({ value, label: t(unitLabels[value]) })),
);

const draft = reactive<Record<SettingsField, Duration>>({
  read_retention_seconds: { unit: 'days' },
  unread_retention_seconds: { unit: 'days' },
  aggregation_seconds: { unit: 'minutes' },
});
const current = shallowRef<Settings>();
const saved = ref(false);
const conflicted = ref(false);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "notifications-settings", "NotificationSettingsView", "load"], (signal) => http.json(url, parse, { signal }), {
  onDenied: clearSettings,
});
const write = useMutation({ onDenied: clearSettings });
const loading = computed(() => load.status.value === 'loading');
const locked = computed(
  () => loading.value || write.busy.value || write.uncertain.value,
);

const duration = (key: SettingsField) =>
  (draft[key].value ?? 0) * units[draft[key].unit];
const proposal = computed<Settings>(() => ({
  revision: current.value?.revision ?? 0,
  read_retention_seconds: duration('read_retention_seconds'),
  unread_retention_seconds: duration('unread_retention_seconds'),
  aggregation_seconds: duration('aggregation_seconds'),
}));
const validation = computed(() => safeParse(schema, proposal.value));
const valid = computed(() =>
  validation.value.success &&
  fields.every(({ key }) => Number.isSafeInteger(draft[key].value)) &&
  proposal.value.aggregation_seconds <= proposal.value.unread_retention_seconds,
);

function splitDuration(seconds: number) {
  const unit = unitOrder.find(candidate => seconds % units[candidate] === 0) ?? 'seconds';
  return { unit, value: seconds / units[unit] };
}

const format = computed(() => createFormatters(locale.value));
function formatDuration(seconds: number) {
  const { unit, value } = splitDuration(seconds);
  return format.value.number(value, { style: 'unit', unit: unit.slice(0, -1), unitDisplay: 'long' });
}

const formFields = computed(() => fields.map(field => {
  const { key } = field;
  const issue = validation.value.issues?.find(i => i.path?.[0]?.key === key && i.type === 'max_value');
  const maximum = issue?.requirement;
  const before = current.value?.[key];
  const after = proposal.value[key];
  const error = !Number.isSafeInteger(draft[key].value) ||
    validation.value.issues?.some(i => i.path?.[0]?.key === key) === true;
  const message = typeof maximum === 'number'
    ? t('notificationSettings.maximum', { limit: formatDuration(maximum) })
    : valid.value && before !== undefined && before !== after
      ? t('notificationSettings.change', { before: formatDuration(before), after: formatDuration(after) })
      : '';
  return { ...field, error, limit: typeof maximum === 'number', message, messageId: message ? key + '-change' : undefined };
}));
const onlyLimitErrors = computed(() =>
  formFields.value.some(field => field.limit) && formFields.value.every(field => !field.error || field.limit) &&
  proposal.value.aggregation_seconds <= proposal.value.unread_retention_seconds,
);

const edited = computed(
  () =>
    current.value &&
    fields.some(({ key }) => current.value?.[key] !== duration(key)),
);
const shrinksRetention = computed(
  () =>
    current.value &&
    (duration('read_retention_seconds') <
      current.value.read_retention_seconds ||
      duration('unread_retention_seconds') <
        current.value.unread_retention_seconds),
);
const error = computed(() => {
  if (conflicted.value) return t('notificationSettings.conflict');
  const code = write.error.value || load.error.value;
  return code ? errorText(code) : '';
});

watch(edited, (dirty) => {
  if (dirty) saved.value = false;
});
watch(
  () => session?.state.value,
  (state, previous) => {
    if (state === 'guest' && previous === 'member') {
      load.clear();
      clearSettings();
    }
  },
);
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return edited.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});

function clearSettings() {
  current.value = undefined;
  for (const { key } of fields) draft[key].value = undefined;
  saved.value = false;
  conflicted.value = false;
}

function apply(settings: Settings) {
  for (const { key } of fields) draft[key] = splitDuration(settings[key]);
  current.value = settings;
}

async function refresh() {
  if (locked.value) return;
  clearSettings();
  write.dismiss();
  await load.reload();
  if (load.data.value) apply(load.data.value);
}

function processSave(outcome: Settings | undefined) {
  if (session?.state.value === 'guest') return;
  if (outcome) {
    apply(outcome);
    saved.value = true;
    return;
  }
  if (
    write.error.value === 'settings_revision_conflict' ||
    write.error.value === 'idempotency_conflict'
  ) {
    conflicted.value = true;
  }
}

async function save() {
  if (
    !current.value ||
    !edited.value ||
    !valid.value ||
    locked.value ||
    conflicted.value
  )
    return;
  processSave(
    await write.run('notification-settings', proposal.value, (frozen, key) =>
      http.json(url, parse, { method: 'PUT', body: frozen, key }),
    ),
  );
}

async function retrySave() {
  const result = await write.retry();
  processSave(result === undefined ? undefined : parse(result));
}

onMounted(refresh);
</script>

<template>
  <AdminPage :title="t('notificationSettings.title')" :description="t('notificationSettings.description')">
    <Card class="w-full max-w-2xl">
      <Spin :spinning="loading" :aria-label="t('page.common.loading')">
        <Alert
          v-if="error"
          class="!mb-4"
          :message="error"
          show-icon
          type="error"
        />
        <Alert
          v-if="saved"
          class="!mb-4"
          :message="t('notificationSettings.saved')"
          show-icon
          type="success"
        />
        <Form v-if="current" layout="vertical" @submit.prevent="save">
          <FormItem
            v-for="field in formFields"
            :key="field.key"
            :label="t(field.label)"
            :html-for="field.key"
          >
            <div class="grid max-w-xs grid-cols-2 gap-2">
              <InputNumber
                :id="field.key"
                v-model:value="draft[field.key].value"
                :disabled="locked || conflicted"
                :aria-describedby="field.messageId"
                :aria-invalid="field.error"
                class="!w-full"
              />
              <label class="sr-only" :for="`${field.key}-unit`">
                {{ t(field.label) }} · {{ t('notificationSettings.timeUnit') }}
              </label>
              <Select
                :id="`${field.key}-unit`"
                v-model:value="draft[field.key].unit"
                :disabled="locked || conflicted"
                :options="unitOptions"
                :aria-describedby="field.messageId"
                class="w-full"
              />
            </div>
            <div
              v-if="field.message"
              :id="field.messageId"
              :role="field.error ? 'alert' : 'status'"
              class="mt-1 text-sm"
              :class="field.error ? 'text-destructive' : 'text-muted-foreground'"
            >
              {{ field.message }}
            </div>
          </FormItem>
          <Alert
            v-if="edited && !valid && !onlyLimitErrors"
            class="!mb-4"
            :message="t('notificationSettings.invalid')"
            show-icon
            type="error"
          />
          <Alert
            v-else-if="valid && shrinksRetention"
            class="!mb-4"
            :message="t('notificationSettings.retentionWarning')"
            show-icon
            type="warning"
          />
          <Button
            :disabled="locked || !valid || !edited || conflicted"
            :loading="write.busy.value"
            html-type="submit"
            type="primary"
          >
            {{ t('page.common.save') }}
          </Button>
        </Form>
        <Button
          v-if="write.uncertain.value"
          class="mt-3"
          :loading="write.busy.value"
          @click="retrySave"
        >
          {{ t('page.common.retry') }}
        </Button>
        <Button
          v-else-if="!loading && (!current || conflicted)"
          class="mt-3"
          @click="refresh"
        >
          {{ t('page.common.retry') }}
        </Button>
      </Spin>
    </Card>
  </AdminPage>
</template>
