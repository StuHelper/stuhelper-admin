<script setup lang="ts">
import type { ScreeningSettings } from './api';

import { computed, ref, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Form, FormItem, Modal, Select, Switch } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { useProfileScreening } from './api';
const _instanceId = useId();

const emit = defineEmits<{ close: []; denied: [] }>();
const { t } = useI18n();
const api = useProfileScreening();
const settings = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "profile-screening", "ScreeningSettingsDialog", "settings", _instanceId], api.settings, { onDenied: () => emit('denied') });
const mutation = useMutation({ onDenied: () => emit('denied') });
const draft = ref<ScreeningSettings>();
const stale = ref(false);
const saved = ref(false);
const locked = computed(() => mutation.busy.value || mutation.uncertain.value);
const subjects = ['nickname', 'avatar'] as const;
const dirty = computed(() => {
  const current = settings.data.value;
  const edited = draft.value;
  return !!(current && edited && subjects.some((kind) =>
    current[kind].enabled !== edited[kind].enabled ||
    current[kind].local_rule !== edited[kind].local_rule,
  ));
});
const outcomes = computed(() => (['pass', 'reject', 'refer'] as const)
  .map((value) => ({ value, label: t(`page.profileScreening.rules.${value}`) })));

watch(settings.data, (current) => {
  draft.value = current && { revision: current.revision, nickname: { ...current.nickname }, avatar: { ...current.avatar } };
});
void settings.reload();

function leaveMessage() {
  if (mutation.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || mutation.busy.value ? t('page.common.leaveUnsaved') : '';
}
const canLeave = useLeaveGuard(leaveMessage);

async function close() {
  if (locked.value) return;
  if (await canLeave()) emit('close');
}

function changed() {
  saved.value = false;
  stale.value = false;
  mutation.dismiss();
}

async function finish(result: unknown) {
  if (result !== undefined) {
    saved.value = true;
    await settings.reload();
  } else if (mutation.error.value === 'conflict') {
    stale.value = true;
    mutation.dismiss();
    await settings.reload();
  }
}

async function save() {
  if (!draft.value || !dirty.value || locked.value) return;
  changed();
  await finish(await mutation.run('screening-settings', draft.value, api.save));
}

async function retry() {
  await finish(await mutation.retry());
}
</script>

<template>
  <Modal
    open
    :title="t('page.profileScreening.title')"
    width="min(440px, 100vw)"
    :mask-closable="!locked"
    :footer="null"
    :closable="!locked"
    :keyboard="!locked"
    @cancel="close"
  >
    <Alert v-if="stale" type="warning" show-icon class="mb-3" :message="t('page.profileScreening.stale')" />
    <MutationAlert
      class="mb-3"
      :busy="mutation.busy.value"
      :error="mutation.error.value"
      :success="saved ? t('page.profileScreening.saved') : ''"
      :uncertain="mutation.uncertain.value"
      @retry="retry"
    />
    <LoadState :status="settings.status.value" :error="settings.error.value" @retry="settings.reload">
      <Form v-if="draft" layout="vertical" @submit.prevent="save">
        <fieldset
          v-for="kind in subjects"
          :key="kind"
          :data-testid="`screening-${kind}`"
          class="mb-4 rounded-md border p-3"
        >
          <legend class="px-1 font-semibold">{{ t(`page.profileScreening.${kind}`) }}</legend>
          <FormItem :label="t('page.profileScreening.enable')" :html-for="`screening-enable-${kind}`">
            <Switch
              :id="`screening-enable-${kind}`"
              v-model:checked="draft[kind].enabled"
              :disabled="locked"
              @change="changed"
            />
          </FormItem>
          <FormItem :label="t('page.profileScreening.rule')" :html-for="`screening-rule-${kind}`">
            <Select
              :id="`screening-rule-${kind}`"
              v-model:value="draft[kind].local_rule"
              :disabled="locked || !draft[kind].enabled"
              :options="outcomes"
              :virtual="false"
              @change="changed"
              @keydown.esc="stopExpandedSelectEscape"
            />
          </FormItem>
        </fieldset>
        <Button type="primary" html-type="submit" :loading="mutation.busy.value" :disabled="!dirty || locked">
          {{ t('page.common.save') }}
        </Button>
      </Form>
    </LoadState>
  </Modal>
</template>
