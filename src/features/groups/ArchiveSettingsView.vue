<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { ArchiveSettings, ArchiveSettingsInput, ArchiveSettingsRead } from './api';

import { scopedKey, staleTimes } from '@stuhelper/sdk/query-keys';
import { computed, onActivated, onDeactivated, ref, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Form, FormItem, Tag } from 'ant-design-vue';

import { useMutation, useScopedQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useDateTimeInput } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useGroupsAdmin } from './api';

const { t } = useI18n();
const api = useGroupsAdmin();
const format = useFormat();
const time = useDateTimeInput();
const session = useSession();
const active = ref(true);
const saved = shallowRef<ArchiveSettings>();
const newest = shallowRef<ArchiveSettingsRead>();
const worker = shallowRef<ArchiveSettingsRead['worker']>();
const enroll = ref(false);
const enrollQQ = ref(false);
const enrollOneBot = ref(false);
const cutoff = ref('');
const cleanup = ref(false);
const days = ref<number>();
const message = ref('');
const accessError = ref('');
const save = useMutation({ onDenied: (cause) => clearPolicy(cause.code) });
const locked = computed(() => save.busy.value || save.uncertain.value);
let compareNext = false;

function fill(policy: ArchiveSettings) {
  saved.value = policy;
  const enrollment = policy.automatic_enrollment;
  enroll.value = enrollment.enabled;
  enrollQQ.value = enrollment.platforms.includes('qq');
  enrollOneBot.value = enrollment.platforms.includes('onebot');
  cutoff.value = enrollment.until ? (time.fromInstant(enrollment.until) ?? '') : '';
  cleanup.value = policy.retention_days !== null;
  days.value = policy.retention_days ?? 30;
}

function clearPolicy(code: string) {
  accessError.value = code;
  saved.value = undefined;
  newest.value = undefined;
  worker.value = undefined;
  enroll.value = false;
  enrollQQ.value = false;
  enrollOneBot.value = false;
  cutoff.value = '';
  cleanup.value = false;
  days.value = undefined;
  message.value = '';
}

const instant = computed(() =>
  time.toInstant(cutoff.value.length === 16 ? `${cutoff.value}:00` : cutoff.value),
);
const platforms = computed(() => {
  const values: ArchiveSettingsInput['automatic_enrollment']['platforms'] = [];
  if (enrollQQ.value) values.push('qq');
  if (enrollOneBot.value) values.push('onebot');
  return values;
});
const edited = computed(() => ({
  automatic_enrollment: { enabled: enroll.value, until: instant.value ?? null, platforms: platforms.value },
  retention_days: cleanup.value ? (days.value ?? null) : null,
}));
const dirty = computed(() => {
  const policy = saved.value;
  if (!policy) return false;
  const enrollment = policy.automatic_enrollment;
  const unchangedTime = Date.parse(enrollment.until ?? '') === Date.parse(instant.value ?? '')
    || (!enrollment.until && !cutoff.value);
  return enroll.value !== enrollment.enabled || platforms.value.length !== enrollment.platforms.length
    || platforms.value.some((platform) => !enrollment.platforms.includes(platform))
    || !unchangedTime || edited.value.retention_days !== policy.retention_days
    || cleanup.value && days.value === undefined;
});
const invalidCutoff = computed(() => enroll.value && (
  !instant.value || Date.parse(instant.value) <= Date.now()
));
const valid = computed(() => (
  (!enroll.value || !invalidCutoff.value && platforms.value.length > 0)
  && (!cleanup.value || (days.value !== undefined && Number.isInteger(days.value) && days.value >= 1 && days.value <= 365))
));

const pollInterval = computed<false | number>(() => (active.value && !locked.value && Boolean(saved.value) ? 8000 : false));

const settingsQuery = useScopedQuery<ArchiveSettingsRead>(
  (scope) => scopedKey(scope, 'groups', 'archive-settings'),
  async (signal) => {
    const compare = compareNext;
    compareNext = false;
    accessError.value = '';
    try {
      const result = await api.archiveSettings(signal);
      worker.value = result.worker;
      if (!saved.value || !dirty.value) {
        fill(result);
        newest.value = undefined;
      } else if (compare) {
        saved.value = result;
        save.dismiss();
        message.value = t('page.common.compareNotice');
        newest.value = undefined;
      } else if (result.revision !== saved.value.revision) {
        newest.value = result;
      } else {
        newest.value = undefined;
      }
      return result;
    } catch (error) {
      worker.value = undefined;
      throw error;
    }
  },
  {
    immediate: true,
    enabled: () => active.value && !locked.value,
    keepData: true,
    staleTime: staleTimes.sensitive,
    refetchInterval: pollInterval,
    onDenied: (cause) => clearPolicy(cause.code),
  },
);

const readBusy = computed(() => settingsQuery.isFetching.value);
const readError = computed(() => settingsQuery.error.value);
const workerState = computed(() => worker.value?.state ?? (readError.value ? 'stale' : 'unreported'));

async function refresh(compare = false) {
  if (locked.value || readBusy.value) return;
  compareNext = compare;
  await settingsQuery.reload();
}

function reloadForComparison() {
  void refresh(true);
}

async function finish(result?: ArchiveSettings) {
  if (!result || !saved.value) return;
  fill(result);
  newest.value = undefined;
  worker.value = undefined;
  message.value = t('page.common.saved');
  await refresh();
}

async function submit() {
  const policy = saved.value;
  if (!policy || !dirty.value || !valid.value || newest.value || locked.value) return;
  message.value = '';
  const input = { ...edited.value, expected_revision: policy.revision };
  await finish(await save.run('group-archive-settings', input, (body, key) => api.saveArchiveSettings(body, key)));
}

async function retry() {
  await finish(await save.retry() as ArchiveSettings | undefined);
}

watch(() => session.session.value?.profile.id, (current, previous) => {
  if (previous && previous !== current) {
    settingsQuery.clear();
    clearPolicy('');
  }
});

onActivated(() => {
  active.value = true;
  void settingsQuery.reload();
});
onDeactivated(() => {
  active.value = false;
  settingsQuery.clear();
});
useLeaveGuard(() => {
  if (locked.value) return t('page.common.leaveUncertain');
  return dirty.value ? t('page.common.leaveUnsaved') : '';
});
</script>

<template>
  <AdminPage :title="t('groupArchiveSettings.title')">
    <RouterLink to="/qq/groups" class="mb-4 inline-block text-primary hover:underline">{{ t('page.groups.back') }}</RouterLink>
    <LoadState v-if="!saved || accessError || readError" :status="accessError || readError ? 'error' : 'loading'" :error="accessError || readError" @retry="refresh()" />
    <div v-else class="grid gap-4">
      <Card :bordered="false">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="space-y-2">
            <p class="flex flex-wrap items-center gap-2">
              <span>{{ t('groupArchiveSettings.worker') }}</span>
              <Tag :color="workerState === 'applied' ? 'green' : 'orange'" role="status">{{ t(`groupArchiveSettings.states.${workerState}`) }}</Tag>
            </p>
            <p v-if="worker?.reported_at && worker.reported_revision !== null" class="text-muted-foreground text-sm" data-testid="archive-worker-observation">
              {{ t('groupArchiveSettings.reportedAt', { time: format.dateTime(worker.reported_at), revision: format.number(worker.reported_revision) }) }}
            </p>
          </div>
          <Button :disabled="locked" :loading="readBusy" @click="refresh()">{{ t('page.common.refresh') }}</Button>
        </div>
      </Card>
      <Card :bordered="false">
        <Form layout="vertical" @submit.prevent="submit">
          <div class="grid gap-6 lg:grid-cols-2">
            <section class="min-w-0 space-y-3">
              <h2 class="text-base font-semibold">{{ t('groupArchiveSettings.enrollment') }}</h2>
              <Checkbox v-model:checked="enroll" :disabled="locked">{{ t('groupArchiveSettings.enableEnrollment') }}</Checkbox>
              <template v-if="enroll">
                <fieldset class="flex flex-wrap gap-3">
                  <legend class="mb-2">{{ t('groupArchiveSettings.platforms') }}</legend>
                  <Checkbox v-model:checked="enrollQQ" :disabled="locked">{{ t('groupArchiveSettings.platformQQ') }}</Checkbox>
                  <Checkbox v-model:checked="enrollOneBot" :disabled="locked">{{ t('groupArchiveSettings.platformOneBot') }}</Checkbox>
                </fieldset>
                <FormItem :label="t('groupArchiveSettings.deadline')" html-for="archive-enrollment-cutoff" required>
                  <input id="archive-enrollment-cutoff" v-model="cutoff" type="datetime-local" step="1" class="ant-input w-full" :disabled="locked" />
                  <p class="text-muted-foreground mt-1 text-sm">{{ t('page.common.timeZoneInput', { zone: time.zone.value }) }}</p>
                  <p v-if="cutoff && invalidCutoff" class="text-destructive mt-1 text-sm">{{ t('groupArchiveSettings.futureDeadline') }}</p>
                </FormItem>
              </template>
            </section>
            <section class="min-w-0 space-y-3">
              <h2 class="text-base font-semibold">{{ t('groupArchiveSettings.retention') }}</h2>
              <Checkbox v-model:checked="cleanup" :disabled="locked">{{ t('groupArchiveSettings.enableCleanup') }}</Checkbox>
              <FormItem v-if="cleanup" :label="t('groupArchiveSettings.retentionDays')" html-for="archive-retention-days" required>
                <NumericDraft :before="saved?.retention_days" id="archive-retention-days" :value="days" :minimum="1" :maximum="365" :disabled="locked" class="w-full" @update:value="(value) => (days = typeof value === 'number' ? value : undefined)" />
              </FormItem>
            </section>
          </div>
          <Alert v-if="newest || save.error.value === 'conflict'" class="mt-4" type="warning" :message="t('page.errors.conflict')">
            <template #action>
              <Button :disabled="locked || readBusy" @click="reloadForComparison">{{ t('page.common.reloadCompare') }}</Button>
            </template>
          </Alert>
          <MutationAlert class="mt-4" :busy="save.busy.value" :error="save.error.value === 'conflict' ? '' : save.error.value" :uncertain="save.uncertain.value" :success="message" @retry="retry" />
          <Button class="mt-4" type="primary" html-type="submit" :loading="save.busy.value" :disabled="locked || !valid || !dirty || !!newest">{{ t('page.common.save') }}</Button>
        </Form>
      </Card>
    </div>
  </AdminPage>
</template>
