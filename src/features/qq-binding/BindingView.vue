<script setup lang="ts">
import type { ConnectSettings, NumberSettings, Part, Status } from './api';

import { computed, onMounted, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Input, List, ListItem, Modal, Radio, RadioGroup, Switch, Tag } from 'ant-design-vue';

import { userFromJump, type UserMatch } from '#/features/information-query/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { useAccountJump } from '#/shared/account-jump';
import { errorCode } from '#/shared/api/errors';
import { useCapabilities } from '#/shared/capabilities';
import { isDeniedError, useScopedQuery, useLatestRequest, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { parts, useQqBindingAdmin, validConflictReference } from './api';
import BotReplyPolicyCard from './BotReplyPolicyCard.vue';
import CodeGuideBotNamesCard from './CodeGuideBotNamesCard.vue';

const { t } = useI18n();
const errorText = useErrorText();
const api = useQqBindingAdmin();
const accountJump = useAccountJump();
const session = useSession();
const capabilities = useCapabilities();
const repliesAllowed = ref(false);
const settingsDenied = ref(false);
const showBindingTools = computed(() => !settingsDenied.value || !repliesAllowed.value);

const selectedUser = ref<UserMatch>();
const conflictRole = ref<'holder' | 'requester'>();
const shown = ref('');
const releasedPart = ref<Part>();
const status = shallowRef<Status>();
const loading = ref(false);
const lookupError = ref('');
const accountRead = useLatestRequest();
const reference = ref('');
const conflict = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "qq-binding", "BindingView", "conflict"], (signal) => api.inspectConflict(reference.value.trim(), signal), { onDenied: clearInspection });
const conflictInfo = conflict.data;
const lookupConflict = () => {
  if (validConflictReference(reference.value.trim())) return conflict.reload();
};

onMounted(() => {
  const jumped = accountJump.consume('qqBinding');
  void loadSettings();
  void loadConnectSettings();
  if (jumped) selectUser(userFromJump(jumped));
});

const settings = shallowRef<NumberSettings>();
const selectedMode = ref<NumberSettings['number_mode']>('code');
const settingsLoading = ref(false);
const settingsError = ref('');
const settingsSaved = ref(false);
const writeSettings = useMutation();
const canEditConnectSettings = ref(true);
const connectRead = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "qq-binding", "BindingView", "connectRead"], signal => api.connectSettings(signal), { onDenied: () => { canEditConnectSettings.value = false; } });
const connectSettings = connectRead.data;
const connectEnabled = ref(false);
const connectSaved = ref(false);
const writeConnect = useMutation({ onDenied: connectRead.clear });
const connectChanged = computed(() => connectSettings.value && connectEnabled.value !== connectSettings.value.enabled);

async function loadConnectSettings() {
  await connectRead.reload();
  if (connectSettings.value) connectEnabled.value = connectSettings.value.enabled;
}

async function saveConnectSettings() {
  const current = connectSettings.value;
  if (!current) return;
  connectSaved.value = false;
  const value = { enabled: connectEnabled.value, revision: current.revision };
  if (!connectChanged.value && !writeConnect.uncertain.value) return;
  const saved = writeConnect.uncertain.value
    ? await writeConnect.retry()
    : await writeConnect.run('qq-connect-settings', value, (submitted, key) => api.setConnectSettings(submitted, key));
  if (saved) {
    connectSettings.value = saved as ConnectSettings;
    connectEnabled.value = connectSettings.value.enabled;
    connectSaved.value = true;
  } else if (writeConnect.error.value === 'qq_binding_revision_conflict') {
    await loadConnectSettings();
  }
}
async function loadSettings() {
  settingsLoading.value = true;
  settingsError.value = '';
  try {
    settings.value = await api.settings();
    selectedMode.value = settings.value.number_mode;
    settingsDenied.value = false;
  } catch (error) {
    settingsError.value = errorCode(error);
    if (isDeniedError(error)) settings.value = undefined;
    settingsDenied.value = isDeniedError(error);
  } finally {
    settingsLoading.value = false;
  }
}
async function saveSettings() {
  const current = settings.value;
  if (!current) return;
  settingsSaved.value = false;
  const submitted = { number_mode: selectedMode.value, revision: current.revision };
  const result = writeSettings.uncertain.value ? await writeSettings.retry() : await writeSettings.run('qq-number-mode', submitted, (value, key) => api.setSettings(value, key));
  if (result) {
    settings.value = result as NumberSettings;
    selectedMode.value = settings.value.number_mode;
    settingsSaved.value = true;
  } else if (writeSettings.error.value === 'qq_binding_revision_conflict') {
    await loadSettings();
  }
}

function canRelease(current: Status, part: Part) {
  return current[part].bound || (part === 'connect' && current.connect_login === 'reauthorize');
}

function selectUser(user: undefined | UserMatch) {
  selectedUser.value = user;
  conflictRole.value = undefined;
  if (user) void lookup(user.account);
  else clearInspection();
}

function inspectConflictParty(role: 'holder' | 'requester') {
  const details = conflictInfo.value;
  if (!details) return;
  selectedUser.value = undefined;
  conflictRole.value = role;
  void lookup(role === 'holder' ? details.holder_owner : details.requester_owner);
}

async function lookup(key: string) {
  if (!key || locked.value) return;
  const { signal, isCurrent } = accountRead.start();
  shown.value = '';
  loading.value = true;
  lookupError.value = '';
  status.value = undefined;
  releasedPart.value = undefined;
  releasing.value = undefined;
  try {
    const current = await api.inspect(key, signal);
    if (!isCurrent()) return;
    status.value = current;
    shown.value = key;
  } catch (error) {
    if (!isCurrent()) return;
    lookupError.value = errorCode(error);
    if (isDeniedError(error)) {
      selectedUser.value = undefined;
      conflictRole.value = undefined;
      conflict.clear();
    }
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

const releasing = ref<Part>();
const comparing = ref(false);
const release = useMutation({
  onDenied: () => {
    clearInspection();
    conflict.clear();
  },
});
const locked = computed(() => release.busy.value || release.uncertain.value);
const loginMessage = computed(() => {
  switch (status.value?.connect_login) {
    case 'linked':
    case 'reauthorize': {
      return t('qqBindingAudit.loginPresent');
    }
    case 'out_of_sync': {
      return t('qqBindingAudit.loginMismatch');
    }
    case 'unavailable': {
      return t('qqBindingAudit.loginUnavailable');
    }
    case 'unbound': {
      return t('qqBindingAudit.loginUnbound');
    }
    default: {
      return '';
    }
  }
});
function clearInspection() {
  accountRead.clear();
  loading.value = false;
  status.value = undefined;
  shown.value = '';
  selectedUser.value = undefined;
  conflictRole.value = undefined;
  releasedPart.value = undefined;
  releasing.value = undefined;
  comparing.value = false;
}
watch(session.state, (state, prev) => {
  if (prev === 'member' && state === 'guest') {
    clearInspection();
    conflict.clear();
    connectRead.clear();
  }
});
useLeaveGuard(() => {
  if (writeSettings.uncertain.value || release.uncertain.value || writeConnect.uncertain.value) return t('page.common.leaveUncertain');
  if (writeSettings.busy.value || release.busy.value || writeConnect.busy.value || connectChanged.value || (settings.value && selectedMode.value !== settings.value.number_mode)) return t('page.common.leaveUnsaved');
  return '';
});
function startRelease(part: Part) {
  releasing.value = part;
  comparing.value = false;
  release.dismiss();
}
async function confirmRelease() {
  const part = releasing.value;
  const current = status.value;
  const target = shown.value;
  if (!part || !current || !canRelease(current, part) || !target) return;
  const body = { kind: part, revision: current[part].revision };
  const result = await release.run(`release:${target}:${part}:${body.revision}`, body, (value, key) => api.release(target, value, key));
  if (result && shown.value === target) released(part, result);
}
async function retry() {
  const part = releasing.value;
  const target = shown.value;
  const result = await release.retry();
  if (part && result && shown.value === target) released(part, result as Status);
}
function released(part: Part, result: Status) {
  status.value = { ...result, connect_login: result.connect_login ?? status.value?.connect_login };
  conflict.clear();
  releasing.value = undefined;
  comparing.value = false;
  releasedPart.value = part;
}
async function reloadCompare() {
  const target = shown.value;
  if (!target) return;
  const { signal, isCurrent } = accountRead.start();
  try {
    const refreshed = await api.inspect(target, signal);
    if (!isCurrent()) return;
    status.value = refreshed;
    release.dismiss();
    comparing.value = true;
  } catch (error) {
    if (!isCurrent()) return;
    const code = errorCode(error);
    lookupError.value = code;
    if (isDeniedError(error)) {
      clearInspection();
      conflict.clear();
    }
    else releasing.value = undefined;
  }
}
const savedPartSummary = computed(() => {
  const part = releasing.value;
  const current = status.value;
  if (!part || !current) return '';
  return `${t(`page.qqBinding.parts.${part}`)}: ${t(current[part].bound ? 'page.qqBinding.bound' : 'page.qqBinding.unbound')}`;
});
function cancelRelease() {
  if (!locked.value) releasing.value = undefined;
}
</script>

<template>
  <AdminPage :title="t('page.qqBinding.title')" :description="t('page.qqBinding.intro')">
    <div class="flex flex-col gap-4">
      <template v-if="showBindingTools">
        <Card :bordered="false" :title="t('page.qqBinding.numberMode')" :loading="settingsLoading">
          <Alert v-if="settingsError" type="error" show-icon role="alert" :message="errorText(settingsError)" />
          <Form v-if="settings" layout="vertical" @submit.prevent="saveSettings">
            <FormItem>
              <RadioGroup :aria-label="t('page.qqBinding.numberMode')" v-model:value="selectedMode" :disabled="writeSettings.busy.value || writeSettings.uncertain.value">
                <Radio value="code">{{ t('page.qqBinding.modeCode') }}</Radio>
                <Radio value="manual">{{ t('page.qqBinding.modeManual') }}</Radio>
              </RadioGroup>
            </FormItem>
            <MutationAlert :busy="writeSettings.busy.value" :error="writeSettings.error.value" :uncertain="writeSettings.uncertain.value" @retry="saveSettings" />
            <Button type="primary" html-type="submit" :loading="writeSettings.busy.value" :disabled="selectedMode === settings.number_mode || writeSettings.uncertain.value">{{ t('page.qqBinding.saveMode') }}</Button>
            <Alert v-if="settingsSaved" class="mt-4" type="success" show-icon role="status" :message="t('page.qqBinding.modeSaved')" />
          </Form>
        </Card>
        <Card v-if="canEditConnectSettings" :bordered="false" :title="t('qqConnectSettings.title')" :loading="connectRead.status.value === 'loading'">
          <Alert v-if="connectRead.error.value" type="error" show-icon role="alert" :message="errorText(connectRead.error.value)" />
          <Form v-if="connectSettings" layout="vertical" @submit.prevent="saveConnectSettings">
            <p class="text-muted-foreground mb-3 text-sm">{{ t('qqConnectSettings.description') }}</p>
            <Alert v-if="!connectSettings.available" type="warning" show-icon :message="t('qqConnectSettings.unavailable')" />
            <FormItem :label="t('qqConnectSettings.enabled')" html-for="qq-connect-enabled">
              <Switch
                id="qq-connect-enabled"
                v-model:checked="connectEnabled"
                :aria-label="t('qqConnectSettings.enabled')"
                :disabled="writeConnect.busy.value || writeConnect.uncertain.value || (!connectSettings.available && !connectSettings.enabled)"
              />
            </FormItem>
            <MutationAlert :busy="writeConnect.busy.value" :error="writeConnect.error.value" :uncertain="writeConnect.uncertain.value" @retry="saveConnectSettings" />
            <Button type="primary" html-type="submit" :loading="writeConnect.busy.value" :disabled="!connectChanged || writeConnect.uncertain.value">{{ t('page.common.save') }}</Button>
            <Alert v-if="connectSaved" class="mt-4" type="success" show-icon role="status" :message="t('qqConnectSettings.saved')" />
          </Form>
        </Card>
        <CodeGuideBotNamesCard />
      </template>
      <BotReplyPolicyCard
        v-if="capabilities.has('qq-binding.bot-replies.manage')"
        @access="repliesAllowed = $event"
      />
      <template v-if="showBindingTools">
        <Card :bordered="false">
          <UserSearch class="max-w-2xl" selector input-id="qq-binding-owner" :model-value="selectedUser" :disabled="locked" @update:model-value="selectUser" />
        </Card>
        <Card v-if="loading" :bordered="false" loading />
        <Alert v-if="lookupError" type="error" show-icon role="alert" :message="errorText(lookupError)" />
        <Card v-if="status" :bordered="false" :title="t(conflictRole ? `qqBindingAudit.${conflictRole}` : 'page.qqBinding.result')">
          <Alert class="mb-4" :type="status.complete ? 'success' : 'warning'" show-icon :message="t(status.complete ? 'page.qqBinding.complete' : 'page.qqBinding.incomplete')" />
          <p v-if="status.qq_number" class="mb-4">{{ t('page.qqBinding.number', { number: status.qq_number }) }}</p>
          <p v-if="loginMessage" class="mb-4">{{ loginMessage }}</p>
          <List bordered :data-source="parts">
            <template #renderItem="{ item }">
              <ListItem>
                <div class="flex w-full flex-wrap items-center justify-between gap-2">
                  <span class="font-medium">{{ t(`page.qqBinding.parts.${item}`) }}</span>
                  <span class="flex items-center gap-2">
                    <Tag :color="status[item as Part].bound ? 'green' : undefined">{{ t(status[item as Part].bound ? 'page.qqBinding.bound' : 'page.qqBinding.unbound') }}</Tag>
                    <Button v-if="canRelease(status, item as Part)" danger size="small" :disabled="locked" @click="startRelease(item as Part)">{{ t('page.qqBinding.release') }}</Button>
                  </span>
                </div>
              </ListItem>
            </template>
          </List>
          <Alert
            v-if="releasedPart" class="mt-4" type="success" show-icon role="status"
            :message="t('page.qqBinding.released', { part: t(`page.qqBinding.parts.${releasedPart}`) })"
            :description="releasedPart === 'connect' ? t('qqBindingAudit.connectReleaseHint') : undefined"
          />
        </Card>
        <Card :bordered="false" :title="t('qqBindingAudit.conflictTitle')">
          <Form layout="vertical" class="max-w-2xl" @submit.prevent="lookupConflict">
            <FormItem :label="t('qqBindingAudit.reference')" :extra="t('qqBindingAudit.referenceHint')" html-for="qq-conflict-reference">
              <Input id="qq-conflict-reference" v-model:value="reference" :maxlength="20" dir="ltr" autocomplete="off" allow-clear />
            </FormItem>
            <Button type="primary" html-type="submit" :loading="conflict.status.value === 'loading'" :disabled="!validConflictReference(reference.trim())">
              {{ t('qqBindingAudit.inspectConflict') }}
            </Button>
          </Form>
          <Alert v-if="conflict.error.value" class="mt-4" type="error" show-icon role="alert" :message="errorText(conflict.error.value)" />
          <dl v-if="conflictInfo" class="mt-4 grid gap-2">
            <div><dt class="font-medium">{{ t('qqBindingAudit.reference') }}</dt><dd><bdi>{{ conflictInfo.conflict_ref }}</bdi></dd></div>
            <div><dt class="font-medium">{{ t('qqBindingAudit.binding') }}</dt><dd>{{ t(`page.qqBinding.parts.${conflictInfo.kind}`) }}</dd></div>
          </dl>
          <div v-if="conflictInfo" class="mt-3 flex flex-wrap gap-2">
            <Button :disabled="locked" @click="inspectConflictParty('requester')">{{ t('qqBindingAudit.requester') }}</Button>
            <Button :disabled="locked" @click="inspectConflictParty('holder')">{{ t('qqBindingAudit.holder') }}</Button>
          </div>
          <Alert v-if="conflictInfo && !conflictInfo.holder_bound" class="mt-4" type="info" show-icon :message="t('qqBindingAudit.holderChanged')" />
        </Card>
      </template>
    </div>

    <Modal :open="!!releasing" :closable="!locked" :keyboard="!locked" :title="releasing ? t('page.qqBinding.releaseTitle', { part: t(`page.qqBinding.parts.${releasing}`) }) : ''" :footer="null" :mask-closable="false" @cancel="cancelRelease">
      <Alert v-if="comparing" class="mb-3" type="info" show-icon :message="t('page.common.compareNotice')" :description="savedPartSummary" />
      <p class="text-muted-foreground mb-4 text-sm">{{ t(releasing === 'connect' ? 'qqBindingAudit.connectReleaseHint' : 'page.qqBinding.releaseHint') }}</p>
      <Form layout="vertical" @submit.prevent="confirmRelease">
        <MutationAlert :busy="release.busy.value" :error="release.error.value" :uncertain="release.uncertain.value" @retry="retry" />
        <div class="mt-4 flex flex-wrap gap-2">
          <Button v-if="status && releasing && canRelease(status, releasing)" danger type="primary" html-type="submit" :loading="release.busy.value" :disabled="release.uncertain.value">{{ t('page.qqBinding.confirmRelease') }}</Button>
          <Button :disabled="locked" @click="cancelRelease">{{ t('page.common.cancel') }}</Button>
          <Button v-if="release.error.value === 'qq_binding_revision_conflict'" :disabled="locked" @click="reloadCompare">{{ t('page.common.reloadCompare') }}</Button>
        </div>
      </Form>
    </Modal>
  </AdminPage>
</template>
