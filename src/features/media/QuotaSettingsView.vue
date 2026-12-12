<script setup lang="ts">
import NumberChange from '#/shared/ui/NumberChange.vue';
import type { OperationalPolicy, QuotaName } from './quota-api';

import type { ApiError } from '#/shared/api/errors';

import { computed, onMounted, ref, shallowRef } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import LifecyclePolicyCard from './LifecyclePolicyCard.vue';
import PurposePolicyCard from './PurposePolicyCard.vue';
import { useMediaQuotaApi } from './quota-api';

const MiB = 1024 * 1024;
const groups = [
  {
    title: 'mediaQuotas.upload',
    fields: [
      { key: 'max_open_uploads', label: 'mediaQuotas.openUploads', unit: 1 },
      { key: 'max_files_per_owner', label: 'mediaQuotas.ownerFiles', unit: 1 },
      { key: 'max_versions', label: 'mediaQuotas.fileVersions', unit: 1 },
    ],
  },
  {
    title: 'mediaQuotas.archive',
    fields: [
      { key: 'max_archive_files', label: 'mediaQuotas.archiveFiles', unit: 1 },
      { key: 'max_archive_bytes', label: 'mediaQuotas.archiveSize', unit: MiB },
    ],
  },
] as const satisfies ReadonlyArray<{ fields: ReadonlyArray<{ key: QuotaName; label: string; unit: number }>; title: string }>;
const fields = groups.flatMap((group) => [...group.fields]);
type Field = (typeof fields)[number];

const { t } = useI18n();
const errorText = useErrorText();
const format = useFormat();
const api = useMediaQuotaApi();
const current = shallowRef<OperationalPolicy>();
const draft = ref<Record<QuotaName, '' | number>>();
const saved = ref(false);
const accessError = ref('');
const lifecycleEdits = ref<'clean' | 'uncertain' | 'unsaved'>('clean');
const purposeEdits = ref<'clean' | 'uncertain' | 'unsaved'>('clean');
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "media", "QuotaSettingsView", "load"], api.get, { onDenied: revoke });
const write = useMutation({ onDenied: revoke });
const conflict = computed(() => write.error.value === 'conflict');
const locked = computed(() => write.busy.value || write.uncertain.value || conflict.value);
const limits = computed(() => load.data.value?.limits);

const body = computed<OperationalPolicy | undefined>(() => {
  const value = draft.value;
  if (!current.value || !value) return;
  return {
    revision: current.value.revision,
    max_archive_bytes: numeric(value.max_archive_bytes, MiB),
    max_archive_files: numeric(value.max_archive_files),
    max_files_per_owner: numeric(value.max_files_per_owner),
    max_open_uploads: numeric(value.max_open_uploads),
    max_versions: numeric(value.max_versions),
  };
});
const dirty = computed(() => fields.some(({ key }) => body.value?.[key] !== current.value?.[key]));
const valid = computed(() => fields.every((field) => fieldValid(field)));

function numeric(value: '' | number, unit = 1) {
  return value === '' ? Number.NaN : value * unit;
}

function fieldValid({ key }: Field) {
  const value = body.value?.[key];
  const upper = limits.value?.[key];
  return value !== undefined && upper !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= upper;
}

function adopt(value: OperationalPolicy) {
  current.value = value;
  draft.value = {
    max_archive_bytes: value.max_archive_bytes / MiB,
    max_archive_files: value.max_archive_files,
    max_files_per_owner: value.max_files_per_owner,
    max_open_uploads: value.max_open_uploads,
    max_versions: value.max_versions,
  };
}

function clear() {
  load.clear();
  current.value = undefined;
  draft.value = undefined;
  saved.value = false;
}

function revoke(cause: ApiError) {
  clear();
  lifecycleEdits.value = 'clean';
  purposeEdits.value = 'clean';
  accessError.value = cause.code;
}

async function reload() {
  if (write.busy.value || write.uncertain.value) return;
  clear();
  write.dismiss();
  await load.reload();
  if (load.data.value) adopt(load.data.value.policy);
}

function recordSaved(policy: OperationalPolicy | undefined) {
  if (!policy || accessError.value) return;
  adopt(policy);
  saved.value = true;
}

async function submit() {
  if (!body.value || !dirty.value || !valid.value || locked.value) return;
  saved.value = false;
  recordSaved(await write.run('media-operational-policy', body.value, api.put));
}

async function retry() {
  recordSaved(await write.retry() as OperationalPolicy | undefined);
}

onMounted(reload);
useLeaveGuard(() => {
  if (accessError.value) return '';
  if (write.uncertain.value || lifecycleEdits.value === 'uncertain' || purposeEdits.value === 'uncertain') {
    return t('page.common.leaveUncertain');
  }
  return dirty.value || write.busy.value || lifecycleEdits.value === 'unsaved' || purposeEdits.value === 'unsaved'
    ? t('page.common.leaveUnsaved')
    : '';
});
</script>

<template>
  <AdminPage :title="t('mediaQuotas.title')" :description="t('mediaQuotas.description')">
    <Alert v-if="accessError" :message="errorText(accessError)" type="error" role="alert" show-icon />
    <Card v-else :bordered="false">
      <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
        <form v-if="draft && limits" :aria-label="t('mediaQuotas.title')" class="grid min-w-0 max-w-2xl gap-4" novalidate @submit.prevent="submit">
          <fieldset
            v-for="group in groups"
            :key="group.title"
            class="grid min-w-0 gap-4 rounded border p-4 sm:grid-cols-2"
            :disabled="locked"
          >
            <legend class="px-1 font-medium">{{ t(group.title) }}</legend>
            <div v-for="field in group.fields" :key="field.key" class="grid min-w-0 content-start gap-1">
              <label :for="`media-quota-${field.key}`">{{ t(field.label) }}</label>
              <input
                :id="`media-quota-${field.key}`"
                v-model="draft[field.key]"
                :aria-describedby="`media-quota-${field.key}-limit`"
                :aria-invalid="!fieldValid(field)"
                :inputmode="field.unit === 1 ? 'numeric' : 'decimal'"
                :max="limits[field.key] / field.unit"
                :min="1 / field.unit"
                :step="field.unit === 1 ? 1 : 'any'"
                class="min-h-[44px] w-full min-w-0 rounded-md border border-muted-foreground/70 bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive"
                dir="ltr"
                type="number"
              />
              <div :id="`media-quota-${field.key}-limit`" class="text-muted-foreground text-sm">
                <NumberChange v-if="fieldValid(field)" :before="current && current[field.key] / field.unit" :after="draft[field.key]" />
                {{ t('mediaQuotas.ceiling', { value: format.number(limits[field.key] / field.unit, { maximumFractionDigits: 20 }) }) }}
              </div>
            </div>
          </fieldset>
          <p v-if="!valid" class="text-destructive text-sm" role="status">{{ t('mediaQuotas.invalid') }}</p>
          <div class="flex flex-wrap gap-2">
            <Button type="primary" html-type="submit" :disabled="!valid || !dirty || locked" :loading="write.busy.value">
              {{ t('page.common.save') }}
            </Button>
            <Button v-if="conflict" @click="reload">{{ t('mediaQuotas.reloadCurrent') }}</Button>
          </div>
        </form>
      </LoadState>
      <MutationAlert
        class="mt-4"
        :busy="write.busy.value"
        :error="write.error.value"
        :success="saved ? t('page.common.saved') : ''"
        :uncertain="write.uncertain.value"
        @retry="retry"
      />
    </Card>
    <div v-if="!accessError" class="mt-4">
      <LifecyclePolicyCard @denied="revoke" @edit-state="lifecycleEdits = $event" />
    </div>
    <div v-if="!accessError" class="mt-4">
      <PurposePolicyCard @denied="revoke" @edit-state="purposeEdits = $event" />
    </div>
  </AdminPage>
</template>
