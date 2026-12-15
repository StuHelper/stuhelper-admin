<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { TeacherRefreshSchedule } from './teacherRefreshSchedule';

import { computed, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Checkbox, Form, FormItem, Input, Select, Tag } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useSession } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { buildScheduleInput, scheduleDraft, useTeacherRefreshSchedule } from './teacherRefreshSchedule';
const _instanceId = useId();

const props = defineProps<{ school: string }>();
const { t } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const api = useTeacherRefreshSchedule();
const session = useSession();
const actor = computed(() => session.session.value?.profile.id);
const published = shallowRef<TeacherRefreshSchedule>();
const draft = ref<ReturnType<typeof scheduleDraft>>();
const saved = ref(false);
const mutation = shallowRef(newMutation());
const locked = computed(() => mutation.value.busy.value || mutation.value.uncertain.value);
const changed = computed(() => published.value && draft.value && JSON.stringify(draft.value) !== JSON.stringify(scheduleDraft(published.value)));
const input = computed(() => published.value && draft.value && buildScheduleInput(draft.value, published.value.revision));
const availableDays = computed(() => Array.from({ length: 28 }, (_, value) => ({ value: value + 1, label: format.value.number(value + 1) })));
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "TeacherRefreshScheduleCard", "load", _instanceId], (signal) => api.read(props.school, signal), { onDenied: clear });
const hideSchedule = computed(() => !published.value && (
  load.status.value !== 'error' || ['forbidden', 'not_found', 'unauthenticated'].includes(load.error.value)
));

function clear() {
  published.value = undefined;
  draft.value = undefined;
  saved.value = false;
}

function adopt(value: TeacherRefreshSchedule) {
  published.value = value;
  draft.value = scheduleDraft(value);
}

function newMutation() {
  const school = props.school;
  const identity = actor.value;
  return useMutation({ onDenied: () => {
    if (props.school !== school || actor.value !== identity) return;
    load.clear();
    clear();
  } });
}

watch([() => props.school, actor], ([school, identity]) => {
  load.clear();
  clear();
  mutation.value = newMutation();
  if (school && identity) void load.reload();
}, { immediate: true, flush: 'sync' });

watch(load.data, (value) => {
  if (value) adopt(value);
});

useLeaveGuard(() => {
  if (mutation.value.uncertain.value) return t('page.common.leaveUncertain');
  return changed.value || mutation.value.busy.value ? t('page.common.leaveUnsaved') : '';
});

async function reload() {
  if (changed.value && !(await confirm(t('page.common.leaveUnsaved')))) return;
  clear();
  mutation.value.dismiss();
  void load.reload();
}

async function save(retry = false) {
  const school = props.school;
  const identity = actor.value;
  const saveRequest = mutation.value;
  if (!identity || saveRequest.busy.value || retry !== saveRequest.uncertain.value) return;
  const body = input.value;
  if (!retry && (!body || !changed.value)) return;
  saved.value = false;
  const result = retry
    ? (await saveRequest.retry() as TeacherRefreshSchedule | undefined)
    : body && await saveRequest.run(school, body, (value, key) => api.save(school, value, key));
  if (result && school === props.school && identity === actor.value) {
    adopt(result);
    saved.value = true;
  }
}
</script>

<template>
  <section v-if="!hideSchedule" :aria-label="t('teacherRefreshSchedule.title')">
    <Card :title="t('teacherRefreshSchedule.title')" :bordered="false">
      <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
        <template v-if="published && draft">
          <div class="mb-4 flex flex-wrap items-center gap-2">
            <Tag :color="published.policy.enabled ? 'success' : 'default'" role="status">
              {{ t(published.policy.enabled ? 'teacherRefreshSchedule.active' : 'teacherRefreshSchedule.paused') }}
            </Tag>
            <p class="m-0 text-sm opacity-70">{{ t('teacherRefreshSchedule.hint') }}</p>
          </div>
          <MutationAlert
            class="mb-4"
            :busy="mutation.busy.value"
            :error="mutation.error.value"
            :uncertain="mutation.uncertain.value"
            :success="saved ? t('page.common.saved') : undefined"
            @retry="save(true)"
          />
          <Button v-if="mutation.error.value === 'conflict'" class="mb-3" @click="reload">
            {{ t('teacherRefreshSchedule.reload') }}
          </Button>
          <Form layout="vertical" :disabled="locked" @submit.prevent="save()">
            <FormItem>
              <Checkbox v-model:checked="draft.enabled">{{ t('teacherRefreshSchedule.enabled') }}</Checkbox>
            </FormItem>
            <div class="grid gap-x-4 md:grid-cols-3">
              <FormItem :label="t('teacherRefreshSchedule.days')" html-for="teacher-refresh-schedule-days">
                <Select id="teacher-refresh-schedule-days" v-model:value="draft.days" mode="multiple" :options="availableDays" />
              </FormItem>
              <FormItem :label="t('teacherRefreshSchedule.start')" html-for="teacher-refresh-schedule-start">
                <Input id="teacher-refresh-schedule-start" v-model:value="draft.start" type="time" dir="ltr" />
              </FormItem>
              <FormItem :label="t('teacherRefreshSchedule.minutes')" html-for="teacher-refresh-schedule-minutes">
                <NumericDraft :before="published.policy.window_minutes"
                  id="teacher-refresh-schedule-minutes"
                  :value="draft.minutes ?? undefined"
                  :minimum="5"
                  :maximum="120"
                  @update:value="(value) => draft && (draft.minutes = typeof value === 'number' ? value : null)"
                />
              </FormItem>
            </div>
            <p v-if="changed && !input" class="text-sm text-destructive" role="alert">
              {{ t('teacherRefreshSchedule.invalid') }}
            </p>
            <Button type="primary" html-type="submit" :loading="mutation.busy.value" :disabled="locked || !changed || !input">
              {{ t('page.common.save') }}
            </Button>
          </Form>
        </template>
      </LoadState>
    </Card>
  </section>
</template>
