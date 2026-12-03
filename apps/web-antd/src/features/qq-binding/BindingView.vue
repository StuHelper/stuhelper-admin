<script setup lang="ts">
import type { NumberSettings, Part, Status } from './api';

import { computed, onMounted, ref, shallowRef, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { Alert, Button, Card, Form, FormItem, Input, List, ListItem, Modal, Radio, RadioGroup, Tag } from 'ant-design-vue';

import { useAccountJump } from '#/shared/account-jump';
import { errorCode } from '#/shared/api/errors';
import { isDeniedError, useAsync, useLatestRequest, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { parts, releaseReasonLimit, useQqBindingAdmin, validConflictReference, validReleaseReason } from './api';

const { t } = useI18n();
const errorText = useErrorText();
const api = useQqBindingAdmin();
const accountJump = useAccountJump();
const session = useSession();

const owner = ref('');
const prefilled = ref(false);
const shown = ref('');
const releasedPart = ref<Part>();
const status = shallowRef<Status>();
const loading = ref(false);
const lookupError = ref('');
const accountRead = useLatestRequest();
const reference = ref('');
const conflict = useAsync((signal) => api.inspectConflict(reference.value.trim(), signal), { onDenied: clearInspection });
const conflictInfo = conflict.data;
const lookupConflict = () => {
  if (validConflictReference(reference.value.trim())) return conflict.reload();
};

onMounted(() => {
  const jumped = accountJump.consume('qqBinding');
  void loadSettings();
  if (jumped) {
    owner.value = jumped.principalKey;
    prefilled.value = true;
  }
});

const settings = shallowRef<NumberSettings>();
const selectedMode = ref<NumberSettings['number_mode']>('code');
const settingsLoading = ref(false);
const settingsError = ref('');
const settingsSaved = ref(false);
const writeSettings = useMutation();
async function loadSettings() {
  settingsLoading.value = true;
  settingsError.value = '';
  try {
    settings.value = await api.settings();
    selectedMode.value = settings.value.number_mode;
  } catch (error) {
    settingsError.value = errorCode(error);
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

async function lookup() {
  const key = owner.value.trim();
  if (!key || locked.value) return;
  const { signal, isCurrent } = accountRead.start();
  shown.value = '';
  loading.value = true;
  lookupError.value = '';
  prefilled.value = false;
  status.value = undefined;
  releasedPart.value = undefined;
  try {
    const current = await api.inspect(key, signal);
    if (!isCurrent()) return;
    status.value = current;
    shown.value = key;
  } catch (error) {
    if (!isCurrent()) return;
    lookupError.value = errorCode(error);
    if (isDeniedError(error)) conflict.clear();
  } finally {
    if (isCurrent()) loading.value = false;
  }
}

const releasing = ref<Part>();
const reason = ref('');
const comparing = ref(false);
const release = useMutation({
  onDenied: () => {
    clearInspection();
    conflict.clear();
  },
});
const locked = computed(() => release.busy.value || release.uncertain.value);
const validReason = computed(() => validReleaseReason(reason.value));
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
  releasedPart.value = undefined;
  releasing.value = undefined;
  comparing.value = false;
  reason.value = '';
}
watch(session.state, (state, prev) => {
  if (prev === 'member' && state === 'guest') {
    clearInspection();
    conflict.clear();
  }
});
useLeaveGuard(() => {
  if (writeSettings.uncertain.value || release.uncertain.value) return t('page.common.leaveUncertain');
  if (writeSettings.busy.value || release.busy.value || (releasing.value && reason.value)) return t('page.common.leaveUnsaved');
  return '';
});
function startRelease(part: Part) {
  releasing.value = part;
  reason.value = '';
  comparing.value = false;
  release.dismiss();
}
async function confirmRelease() {
  const part = releasing.value;
  const current = status.value;
  const target = shown.value;
  if (!part || !current || !canRelease(current, part) || !validReason.value || !target) return;
  const body = { kind: part, revision: current[part].revision, reason: reason.value };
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
      <Card :bordered="false">
        <Alert v-if="prefilled" class="mb-4" type="info" show-icon closable :message="t('page.accountJump.prefilledHint')" @close="prefilled = false" />
        <Form layout="vertical" class="max-w-2xl" @submit.prevent="lookup">
          <FormItem :label="t('page.qqBinding.owner')" :extra="t('page.qqBinding.ownerHint')" html-for="qq-binding-owner">
            <Input id="qq-binding-owner" v-model:value="owner" :maxlength="2048" allow-clear autocomplete="off" />
          </FormItem>
          <Button type="primary" html-type="submit" :loading="loading" :disabled="locked || !owner.trim()">{{ t('page.qqBinding.lookup') }}</Button>
        </Form>
      </Card>
      <Alert v-if="lookupError" type="error" show-icon role="alert" :message="errorText(lookupError)" />
      <Card v-if="status" :bordered="false" :title="t('page.qqBinding.result')">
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
          <div><dt class="font-medium">{{ t('qqBindingAudit.requester') }}</dt><dd class="break-all"><bdi>{{ conflictInfo.requester_owner }}</bdi></dd></div>
          <div><dt class="font-medium">{{ t('qqBindingAudit.holder') }}</dt><dd class="break-all"><bdi>{{ conflictInfo.holder_owner }}</bdi></dd></div>
          <div><dt class="font-medium">{{ t('qqBindingAudit.binding') }}</dt><dd>{{ t(`page.qqBinding.parts.${conflictInfo.kind}`) }}</dd></div>
          <div><dt class="font-medium">{{ t('qqBindingAudit.revision') }}</dt><dd>{{ conflictInfo.holder_revision }}</dd></div>
        </dl>
        <Alert v-if="conflictInfo && !conflictInfo.holder_bound" class="mt-4" type="info" show-icon :message="t('qqBindingAudit.holderChanged')" />
      </Card>
    </div>

    <Modal :open="!!releasing" :closable="!locked" :keyboard="!locked" :title="releasing ? t('page.qqBinding.releaseTitle', { part: t(`page.qqBinding.parts.${releasing}`) }) : ''" :footer="null" :mask-closable="false" @cancel="cancelRelease">
      <Alert v-if="comparing" class="mb-3" type="info" show-icon :message="t('page.common.compareNotice')" :description="savedPartSummary" />
      <p class="text-muted-foreground mb-4 text-sm">{{ t(releasing === 'connect' ? 'qqBindingAudit.connectReleaseHint' : 'page.qqBinding.releaseHint') }}</p>
      <Form layout="vertical" @submit.prevent="confirmRelease">
        <FormItem
          :label="t('page.qqBinding.reason')" required html-for="qq-binding-reason"
          :validate-status="reason && !validReason ? 'error' : undefined"
          :extra="t('qqBindingAudit.reasonHint', { limit: releaseReasonLimit })"
        >
          <Input id="qq-binding-reason" v-model:value="reason" :disabled="locked" />
        </FormItem>
        <MutationAlert :busy="release.busy.value" :error="release.error.value" :uncertain="release.uncertain.value" @retry="retry" />
        <div class="mt-4 flex flex-wrap gap-2">
          <Button v-if="status && releasing && canRelease(status, releasing)" danger type="primary" html-type="submit" :loading="release.busy.value" :disabled="!validReason || release.uncertain.value">{{ t('page.qqBinding.confirmRelease') }}</Button>
          <Button :disabled="locked" @click="cancelRelease">{{ t('page.common.cancel') }}</Button>
          <Button v-if="release.error.value === 'qq_binding_revision_conflict'" :disabled="locked" @click="reloadCompare">{{ t('page.common.reloadCompare') }}</Button>
        </div>
      </Form>
    </Modal>
  </AdminPage>
</template>
