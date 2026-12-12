<script setup lang="ts">
import type { BotReplyLocale, BotReplyOutcome, BotReplySettings, BotReplySettingsUpdate, BotReplyTemplates } from './api';

import { computed, onActivated, onDeactivated, onMounted, onScopeDispose, reactive, ref, shallowRef, watch, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Input, Select, Switch } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useSession } from '#/shared/session';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { botReplyLocales, botReplyOutcomes, useQqBindingAdmin } from './api';
const _instanceId = useId();

interface Draft {
  replies?: boolean;
  templates: BotReplyTemplates;
}

const emit = defineEmits<{ access: [allowed: boolean] }>();
const { locale, t } = useI18n();
const api = useQqBindingAdmin();
const session = useSession();
const id = ref<string>();
const language = ref<BotReplyLocale>(botReplyLocales.find(value => value === locale.value) ?? 'zh-CN');
const outcome = ref<BotReplyOutcome>('success');
const items = shallowRef<BotReplySettings[]>([]);
const defaults = shallowRef<BotReplyTemplates>({});
const drafts = reactive(new Map<string, Draft>());
const denied = ref(false);
const saved = ref(false);
const compared = ref(false);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "qq-binding", "BotReplyPolicyCard", "load", _instanceId], signal => api.botReplySettings(signal), { onDenied: deny });
const write = useMutation({ onDenied: deny });
const selected = computed(() => items.value.find(bot => bot.bot_id === id.value));
const draft = computed(() => id.value === undefined ? undefined : drafts.get(id.value));
const displayNames = computed(() => new Intl.DisplayNames([locale.value], { type: 'language' }));
const bots = computed(() => items.value.map(bot => ({
  value: bot.bot_id, label: bot.display_name || t('qqReplies.unnamed', { suffix: bot.bot_id.slice(-4) }),
})));
const enabled = computed(() => draft.value?.replies ?? selected.value?.replies ?? false);
const originalMessage = computed(() => selected.value?.reply_messages[language.value]?.[outcome.value] ?? '');
const message = computed(() => draft.value?.templates[language.value]?.[outcome.value] ?? originalMessage.value);
const placeholder = computed(() => defaults.value[language.value]?.[outcome.value] ?? '');
const conflict = computed(() => write.error.value === 'qq_binding_revision_conflict');
const locked = computed(() => load.status.value === 'loading' || write.busy.value || write.uncertain.value);
const invalidDraft = computed(() => Object.values(draft.value?.templates ?? {}).some(values =>
  botReplyOutcomes.some(value => !!templateError(values[value] ?? '', value))));

useLeaveGuard(() => write.uncertain.value ? t('page.common.leaveUncertain') :
  (drafts.size > 0 || write.busy.value ? t('page.common.leaveUnsaved') : ''));

function templateError(value: string, result: BotReplyOutcome) {
  if (/\p{Cc}/u.test(value) || [...value].length > 400 || new TextEncoder().encode(value).length > 768) return 'invalid';
  const references = value.split('{ref}').length - 1;
  return references > (result === 'conflict_with_ref' ? 1 : 0) ? 'referenceInvalid' : '';
}

function clear() {
  load.clear();
  write.dismiss();
  items.value = [];
  defaults.value = {};
  drafts.clear();
  id.value = undefined;
  saved.value = false;
  compared.value = false;
  emit('access', false);
}

function deny() {
  denied.value = true;
  clear();
}

async function refresh(compare = false) {
  if (locked.value) return;
  denied.value = false;
  await load.reload();
  const result = load.data.value;
  if (!result) {
    if (['not_found', 'qq_binding_not_found'].includes(load.error.value)) deny();
    return;
  }
  items.value = result.items;
  defaults.value = result.defaults;
  for (const botId of drafts.keys()) {
    if (!items.value.some(bot => bot.bot_id === botId)) drafts.delete(botId);
  }
  if (!selected.value) id.value = items.value[0]?.bot_id;
  if (compare) {
    write.dismiss();
    compared.value = true;
  }
  emit('access', true);
}

function select(value: unknown) {
  if (typeof value !== 'string' || locked.value || !items.value.some(bot => bot.bot_id === value)) return;
  id.value = value;
  saved.value = false;
  compared.value = false;
  write.dismiss();
}

function editDraft(update: (changes: Draft) => void) {
  if (id.value === undefined || locked.value || conflict.value) return;
  const changes = draft.value ?? { templates: {} };
  update(changes);
  if (changes.replies === undefined && Object.keys(changes.templates).length === 0) drafts.delete(id.value);
  else drafts.set(id.value, changes);
  saved.value = false;
}

function changeEnabled(value: unknown) {
  if (typeof value !== 'boolean') return;
  editDraft(changes => { changes.replies = value === selected.value?.replies ? undefined : value; });
}

function changeMessage(value: string) {
  editDraft(changes => {
    const key = language.value;
    const result = outcome.value;
    const edits = { ...changes.templates[key] };
    const next = value.trim() || templateError(value, result) ? value : '';
    if (next === originalMessage.value) delete edits[result];
    else edits[result] = next;
    if (Object.keys(edits).length > 0) changes.templates[key] = edits;
    else delete changes.templates[key];
  });
}

function publish(result?: BotReplySettings) {
  if (!result || result.bot_id !== id.value) return;
  items.value = items.value.map(bot => bot.bot_id === result.bot_id ? result : bot);
  drafts.delete(result.bot_id);
  saved.value = true;
  compared.value = false;
}

async function save() {
  const bot = selected.value;
  const changes = draft.value;
  if (!bot || !changes || invalidDraft.value || locked.value || conflict.value) return;
  const templates = { ...bot.reply_messages };
  for (const key of botReplyLocales) {
    const localEdits = changes.templates[key];
    if (!localEdits) continue;
    const merged = { ...templates[key] };
    for (const result of botReplyOutcomes) {
      const value = localEdits[result];
      if (value === '') delete merged[result];
      else if (value !== undefined) merged[result] = value;
    }
    if (Object.keys(merged).length > 0) templates[key] = merged;
    else delete templates[key];
  }
  saved.value = false;
  const body: BotReplySettingsUpdate = {
    bot_id: bot.bot_id, revision: bot.revision, replies: changes.replies ?? bot.replies, reply_messages: templates,
  };
  publish(await write.run('qq-bot-reply-settings', body, (value, key) => api.setBotReplySettings(value, key)));
}

async function retry() {
  publish(await write.retry() as BotReplySettings | undefined);
}

watch(() => session.session.value?.profile.id, (current, previous) => {
  if (previous && previous !== current) deny();
});
onMounted(() => refresh());
onActivated(() => { if (load.status.value === 'idle') void refresh(); });
onDeactivated(clear);
onScopeDispose(clear);
</script>

<template>
  <Card v-if="!denied" :title="t('qqReplies.title')" :bordered="false" data-testid="qq-bot-replies">
    <p class="mb-3 text-sm text-muted-foreground">{{ t('qqReplies.description') }}</p>
    <LoadState :status="load.status.value" :error="load.error.value" @retry="refresh(conflict)" />
    <p v-if="load.status.value === 'ready' && items.length === 0">{{ t('qqReplies.empty') }}</p>
    <Form v-if="selected && load.status.value === 'ready'" class="max-w-xl" layout="vertical" @submit.prevent="save">
      <FormItem :label="t('qqReplies.bot')" html-for="qq-reply-bot">
        <Select
          id="qq-reply-bot" :value="id" :options="bots" show-search option-filter-prop="label"
          :disabled="locked || conflict" @change="select"
        />
      </FormItem>
      <FormItem :label="t('qqReplies.enabled')" html-for="qq-reply-enabled">
        <Switch
          id="qq-reply-enabled" :checked="enabled" :aria-label="t('qqReplies.enabled')"
          :disabled="locked || conflict" @update:checked="changeEnabled"
        />
      </FormItem>
      <div class="grid gap-x-3 sm:grid-cols-2">
        <FormItem :label="t('qqReplies.language')" html-for="qq-reply-language">
          <select id="qq-reply-language" v-model="language" class="ant-input min-h-8 w-full" :disabled="locked">
            <option v-for="key of botReplyLocales" :key="key" :value="key">{{ displayNames.of(key) }}</option>
          </select>
        </FormItem>
        <FormItem :label="t('qqReplies.outcome')" html-for="qq-reply-outcome">
          <select id="qq-reply-outcome" v-model="outcome" class="ant-input min-h-8 w-full" :disabled="locked">
            <option v-for="key of botReplyOutcomes" :key="key" :value="key">{{ t(`qqReplies.outcomes.${key}`) }}</option>
          </select>
        </FormItem>
      </div>
      <FormItem :label="t('qqReplies.message')" html-for="qq-reply-message">
        <Input.TextArea
          id="qq-reply-message" :value="message" :placeholder="placeholder" dir="auto"
          :disabled="locked || conflict" :aria-invalid="!!templateError(message, outcome)"
          :status="templateError(message, outcome) ? 'error' : undefined" @update:value="changeMessage"
        />
        <p v-if="templateError(message, outcome)" class="mt-1 text-sm text-destructive">
          {{ t(`qqReplies.${templateError(message, outcome)}`, { token: '{ref}' }) }}
        </p>
        <p v-else-if="outcome === 'conflict_with_ref'" class="mt-1 text-sm text-muted-foreground">{{ t('qqReplies.reference', { token: '{ref}' }) }}</p>
      </FormItem>
      <Alert v-if="compared" class="mb-3" type="info" show-icon :message="t('page.common.compareNotice')" />
      <Alert v-if="conflict" class="mb-3" type="warning" show-icon :message="t('page.errors.conflict')">
        <template #action>
          <Button :disabled="locked" @click="refresh(true)">{{ t('page.common.reloadCompare') }}</Button>
        </template>
      </Alert>
      <MutationAlert
        :busy="write.busy.value" :uncertain="write.uncertain.value" :error="conflict ? '' : write.error.value"
        :success="saved ? t('page.common.saved') : ''" @retry="retry"
      />
      <Button type="primary" html-type="submit" :disabled="locked || conflict || !draft || invalidDraft">{{ t('page.common.save') }}</Button>
    </Form>
  </Card>
</template>
