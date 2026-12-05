<script setup lang="ts">
import type { GovernanceFlags, GovernancePolicy, GovernancePolicyInput, GovernancePolicyView } from './api';

import { computed, onActivated, onDeactivated, onMounted, onScopeDispose, ref, shallowRef } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, Form, FormItem, Switch, Tag } from 'ant-design-vue';

import { useMutation, useTask } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useGroupsAdmin } from './api';

const props = defineProps<{ group: string }>();
const { t } = useI18n();
const api = useGroupsAdmin();
const errorText = useErrorText();
const format = useFormat();
const keys = ['nickname_ads', 'message_ads', 'recall', 'clear_card'] as const;
const view = shallowRef<GovernancePolicyView>();
const draft = ref<GovernanceFlags>();
const compared = ref(false);
const saved = ref(false);
const read = useTask({ onDenied: clear });
const write = useMutation({ onDenied: clear });
const initial = computed(() => view.value?.desired ?? view.value?.local);
const flags = computed(() => keys.filter(key => key !== 'clear_card' || view.value?.clear_card_available));
const dirty = computed(() => flags.value.some(key => draft.value?.[key] !== initial.value?.[key]));
const conflict = computed(() => write.error.value === 'conflict');
const locked = computed(() => write.busy.value || write.uncertain.value || conflict.value);
let timer: ReturnType<typeof setInterval> | undefined;

useLeaveGuard(() => write.uncertain.value ? t('page.common.leaveUncertain') :
  (dirty.value || write.busy.value ? t('page.common.leaveUnsaved') : ''));

function values(flags: GovernanceFlags): GovernanceFlags {
  const { clear_card, message_ads, nickname_ads, recall } = flags;
  return { clear_card, message_ads, nickname_ads, recall };
}

function clear() {
  read.clear();
  write.dismiss();
  view.value = undefined;
  draft.value = undefined;
  compared.value = false;
  saved.value = false;
}

async function refresh(compare = false) {
  if (read.busy.value || write.busy.value || write.uncertain.value) return;
  const current = initial.value;
  const edits = draft.value;
  const result = await read.run(({ signal }) => api.governance(props.group, signal));
  if (!result) return;
  view.value = result;
  const published = initial.value;
  if (!published || !result.configurable) {
    draft.value = undefined;
    write.dismiss();
    return;
  }
  const next = values(published);
  if (compare && current && edits) {
    for (const key of flags.value) {
      if (edits[key] !== current[key]) next[key] = edits[key];
    }
  }
  next.clear_card = result.clear_card_available && next.clear_card;
  draft.value = next;
  if (compare) {
    write.dismiss();
    compared.value = true;
  }
}

function accept(result?: GovernancePolicy) {
  if (!result || !view.value) return;
  view.value = { ...view.value, desired: result, local: null, state: 'pending', applied_revision: null };
  draft.value = values(result);
  compared.value = false;
  saved.value = true;
}

async function save() {
  if (!draft.value || !view.value?.configurable || !dirty.value || locked.value || read.busy.value) return;
  saved.value = false;
  const body: GovernancePolicyInput = {
    expected_revision: view.value.desired?.revision ?? 0, ...draft.value,
  };
  accept(await write.run('group-governance-policy', body, (value, key) => api.saveGovernance(props.group, value, key)));
}

async function retry() {
  accept(await write.retry() as GovernancePolicy | undefined);
}

function start() {
  if (timer) return;
  void refresh();
  timer = setInterval(() => {
    if (view.value?.configurable && !dirty.value && !locked.value) void refresh();
  }, 5000);
}

function stop() {
  clearInterval(timer);
  timer = undefined;
  clear();
}

onMounted(start);
onActivated(start);
onDeactivated(stop);
onScopeDispose(stop);
</script>

<template>
  <Card v-if="view?.configurable || read.error.value" :bordered="false" :title="t('groupsGovernance.title')" data-testid="group-governance-policy">
    <template #extra>
      <Button :loading="read.busy.value" :disabled="dirty || locked" @click="refresh()">{{ t('page.common.refresh') }}</Button>
    </template>
    <div v-if="view" class="mb-4 flex flex-wrap items-center gap-2">
      <Tag :color="view.state === 'applied' ? 'green' : view.state === 'stale' ? 'orange' : 'default'">
        {{ t(`groupsGovernance.states.${view.state}`) }}
      </Tag>
      <span v-if="view.desired" class="text-sm">{{ t('groupsGovernance.desiredRevision', { revision: format.number(view.desired.revision) }) }}</span>
      <span v-if="view.applied_revision !== null" class="text-sm">{{ t('groupsGovernance.workerRevision', { revision: format.number(view.applied_revision) }) }}</span>
    </div>
    <Alert v-if="read.error.value" class="mb-3" type="error" show-icon :message="errorText(read.error.value)" />
    <p v-if="view && !draft">{{ t('groupsGovernance.awaiting') }}</p>
    <Form v-else-if="draft" class="max-w-2xl" layout="vertical" @submit.prevent="save">
      <div class="grid gap-x-4 sm:grid-cols-2">
        <FormItem v-for="key of flags" :key="key" :label="t(`groupsGovernance.${key}`)" :html-for="`group-governance-${key}`">
          <Switch
            :id="`group-governance-${key}`" v-model:checked="draft[key]" :disabled="locked || read.busy.value"
            :aria-label="t(`groupsGovernance.${key}`)"
          />
        </FormItem>
      </div>
      <Alert v-if="compared" class="mb-3" type="info" show-icon :message="t('page.common.compareNotice')" />
      <Alert v-if="conflict" class="mb-3" type="warning" show-icon :message="t('page.errors.conflict')">
        <template #action>
          <Button :loading="read.busy.value" @click="refresh(true)">{{ t('page.common.reloadCompare') }}</Button>
        </template>
      </Alert>
      <MutationAlert
        :busy="write.busy.value" :uncertain="write.uncertain.value" :error="conflict ? '' : write.error.value"
        :success="saved ? t('page.common.saved') : ''" @retry="retry"
      />
      <Button type="primary" html-type="submit" :disabled="!dirty || locked || read.busy.value">{{ t('page.common.save') }}</Button>
    </Form>
  </Card>
</template>
