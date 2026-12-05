<script setup lang="ts">
import type { CodeGuideBotName } from './api';

import { computed, onActivated, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, Form, FormItem, Input } from 'ant-design-vue';

import { useMutation, useTask } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useSession } from '#/shared/session';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useQqBindingAdmin } from './api';

const { t } = useI18n();
const api = useQqBindingAdmin();
const errorText = useErrorText();
const session = useSession();
const items = shallowRef<CodeGuideBotName[]>([]);
const id = ref('');
const name = ref('');
const message = ref('');
const visible = ref(false);
const denied = ref(false);
const read = useTask({ onDenied: denyAccess });
const write = useMutation({ onDenied: denyAccess });
const selected = computed(() => items.value.find((item) => item.bot_id === id.value));
const changed = computed(() => selected.value && name.value.trim() !== selected.value.display_name);
const invalid = computed(() => [...name.value].length > 128 || /\p{Cc}/u.test(name.value));
const locked = computed(() => read.busy.value || write.busy.value || write.uncertain.value);
const conflict = computed(() => write.error.value === 'qq_binding_revision_conflict');

function select(botId: string) {
  id.value = botId;
  name.value = selected.value?.display_name ?? '';
  message.value = '';
  write.dismiss();
}

function clearAccess() {
  visible.value = false;
  items.value = [];
  id.value = '';
  name.value = '';
  message.value = '';
}

function denyAccess() {
  denied.value = true;
  clearAccess();
}

async function load(compare = false) {
  if (locked.value) return;
  denied.value = false;
  const response = await read.run(({ signal }) => api.codeGuideBotNames(signal));
  if (!response) {
    if (read.error.value === 'not_found' || read.error.value === 'qq_binding_not_found') clearAccess();
    else if (read.error.value && !denied.value) visible.value = true;
    return;
  }
  visible.value = true;
  items.value = response.items;
  if (compare && selected.value) {
    write.dismiss();
    message.value = t('page.common.compareNotice');
  } else {
    select(selected.value?.bot_id ?? items.value[0]?.bot_id ?? '');
  }
}

function publish(result?: CodeGuideBotName) {
  if (!result || result.bot_id !== selected.value?.bot_id) return;
  items.value = items.value.map((item) => item.bot_id === result.bot_id ? result : item);
  name.value = result.display_name;
  message.value = t('qqCodeGuide.saved');
}

async function submit() {
  const bot = selected.value;
  if (!bot || !changed.value || invalid.value || locked.value || conflict.value) return;
  message.value = '';
  const value = { bot_id: bot.bot_id, display_name: name.value.trim(), revision: bot.revision };
  publish(await write.run('qq-code-guide-bot-name', value, (body, key) => api.setCodeGuideBotName(body, key)));
}

async function retry() {
  publish(await write.retry() as CodeGuideBotName | undefined);
}

watch(() => session.session.value?.profile.id, (current, previous) => {
  if (previous && previous !== current) {
    read.clear();
    clearAccess();
  }
});
onMounted(() => { void load(); });
onActivated(() => { void load(); });
onDeactivated(() => { read.clear(); clearAccess(); });
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return changed.value || write.busy.value ? t('page.common.leaveUnsaved') : '';
});
</script>

<template>
  <Card v-if="visible" :bordered="false" :title="t('qqCodeGuide.title')" data-testid="qq-code-guide-bots">
    <p class="text-muted-foreground mb-4 text-sm">{{ t('qqCodeGuide.description') }}</p>
    <Alert v-if="read.error.value" type="warning" show-icon role="alert" :message="errorText(read.error.value)">
      <template #action>
        <Button :disabled="locked" @click="load(conflict)">{{ t('page.common.refresh') }}</Button>
      </template>
    </Alert>
    <p v-if="items.length === 0 && !read.error.value" class="text-muted-foreground">{{ t('qqCodeGuide.empty') }}</p>
    <Form v-if="items.length > 0 && !read.error.value" class="max-w-xl" layout="vertical" @submit.prevent="submit">
      <FormItem :label="t('qqCodeGuide.bot')" html-for="qq-code-guide-bot">
        <select id="qq-code-guide-bot" :value="id" class="ant-input min-h-8 w-full" :disabled="locked" @change="select(($event.target as HTMLSelectElement).value)">
          <option v-for="bot in items" :key="bot.bot_id" :value="bot.bot_id" dir="auto">{{ bot.display_name ? `${bot.display_name} (${bot.bot_id})` : bot.bot_id }}</option>
        </select>
      </FormItem>
      <FormItem :label="t('qqCodeGuide.name')" html-for="qq-code-guide-name">
        <Input id="qq-code-guide-name" v-model:value="name" dir="auto" :disabled="locked" :aria-invalid="invalid" :status="invalid ? 'error' : undefined" />
        <p class="mt-1 text-sm" :class="invalid ? 'text-destructive' : 'text-muted-foreground'">{{ t(invalid ? 'qqCodeGuide.invalid' : 'qqCodeGuide.fallback') }}</p>
      </FormItem>
      <div v-if="conflict" class="mb-4 grid justify-items-start gap-2">
        <Alert class="w-full" type="warning" :message="t('page.errors.conflict')" />
        <Button class="h-auto max-w-full whitespace-normal" :disabled="locked" @click="load(true)">{{ t('page.common.reloadCompare') }}</Button>
      </div>
      <MutationAlert :busy="write.busy.value" :error="conflict ? '' : write.error.value" :uncertain="write.uncertain.value" :success="message" @retry="retry" />
      <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="locked || !changed || invalid || conflict">{{ t('page.common.save') }}</Button>
    </Form>
  </Card>
</template>
