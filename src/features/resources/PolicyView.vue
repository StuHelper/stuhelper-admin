<script setup lang="ts">
import NumberChange from '#/shared/ui/NumberChange.vue';
import type { UploadPolicy } from './policy-api';

import { computed, onMounted, ref, shallowRef } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Select } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { policyBounds, useResourcePolicyApi } from './policy-api';
import UploadPurposePolicyCard from './UploadPurposePolicyCard.vue';

const MiB = 1024 * 1024;
const secondsInMinute = 60;
const uploadFields = [
  { key: 'max_file_size', id: 'max-file-size', label: 'resourcePolicy.maxFile', unit: MiB },
] as const;
const packageFields = [
  { key: 'max_package_bytes', id: 'package-size', label: 'resourcePolicy.packageSize', unit: MiB },
  { key: 'max_package_files', id: 'package-files', label: 'resourcePolicy.packageFiles', unit: 1 },
  { key: 'max_package_parts', id: 'package-parts', label: 'resourcePolicy.packageParts', unit: 1 },
  { key: 'package_ttl_seconds', id: 'package-lifetime', label: 'resourcePolicy.packageLifetime', unit: secondsInMinute },
] as const;
const groups = [
  { heading: 'resourcePolicy.upload', fields: uploadFields },
  { heading: 'resourcePolicy.download', fields: packageFields },
] as const;
const fields = [...uploadFields, ...packageFields];
type Field = (typeof fields)[number];
type Draft = Record<Field['key'], '' | number> & { allowed_types: string[] };

const typeNames: Record<string, string> = {
  'application/pdf': 'PDF',
  'application/zip': 'ZIP',
  'application/x-gzip': 'GZIP',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'DOCX',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'PPTX',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'XLSX',
  'application/epub+zip': 'EPUB',
  'image/gif': 'GIF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'text/csv': 'CSV',
  'text/markdown': 'Markdown',
  'text/plain': 'TXT',
};

const { t } = useI18n();
const errorText = useErrorText();
const api = useResourcePolicyApi();
const active = shallowRef<UploadPolicy>();
const draft = ref<Draft>();
const saved = ref(false);
const globalDenied = ref('');
const purposesAllowed = ref<boolean | undefined>(undefined);
const purposesEdits = ref<'clean' | 'uncertain' | 'unsaved'>('clean');
const view = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "resources", "PolicyView", "view"], api.get, {
  onDenied: (cause) => {
    clear();
    globalDenied.value = cause.code;
  },
});
const save = useMutation({
  onDenied: (cause) => {
    clear();
    globalDenied.value = cause.code;
  },
});
const conflict = computed(() => save.error.value === 'conflict');
const locked = computed(() => save.busy.value || save.uncertain.value || conflict.value);
const types = computed(() => view.data.value?.limits.allowed_types ?? []);
const options = computed(() => types.value.map((value) => ({ value, label: typeNames[value] ?? value })));
const showGlobalCard = computed(() => !globalDenied.value || purposesAllowed.value === false);
const body = computed<undefined | UploadPolicy>(() => {
  if (!active.value || !draft.value) return;
  const value = draft.value;
  return {
    revision: active.value.revision,
    allowed_types: value.allowed_types.toSorted(),
    max_file_size: wireValue(value.max_file_size, MiB),
    max_package_bytes: wireValue(value.max_package_bytes, MiB),
    max_package_files: wireValue(value.max_package_files, 1),
    max_package_parts: wireValue(value.max_package_parts, 1),
    package_ttl_seconds: wireValue(value.package_ttl_seconds, secondsInMinute),
  };
});
const dirty = computed(() => {
  const current = active.value;
  const next = body.value;
  if (!current || !next) return false;
  return fields.some(({ key }) => current[key] !== next[key])
    || current.allowed_types.toSorted().join(',') !== next.allowed_types.join(',');
});
const valid = computed(() => {
  const value = body.value;
  return !!value
    && value.allowed_types.length > 0
    && value.allowed_types.every((type) => types.value.includes(type))
    && fields.every((field) => fieldValid(field))
    && value.max_file_size <= value.max_package_bytes;
});

function wireValue(value: '' | number, unit: number) {
  if (value === '') return Number.NaN;
  const scaled = value * unit;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-8 ? rounded : scaled;
}

function maxFor({ key }: Field) {
  const limits = view.data.value?.limits;
  return key === 'package_ttl_seconds'
    ? policyBounds[key].maximum
    : limits?.[key] ?? policyBounds[key].maximum;
}

function fieldValid(field: Field) {
  const value = body.value?.[field.key];
  return value !== undefined && Number.isSafeInteger(value)
    && value >= policyBounds[field.key].minimum && value <= maxFor(field);
}

function adopt(policy: UploadPolicy) {
  active.value = policy;
  draft.value = {
    allowed_types: [...policy.allowed_types],
    max_file_size: policy.max_file_size / MiB,
    max_package_bytes: policy.max_package_bytes / MiB,
    max_package_files: policy.max_package_files,
    max_package_parts: policy.max_package_parts,
    package_ttl_seconds: policy.package_ttl_seconds / secondsInMinute,
  };
}

function clear() {
  view.clear();
  active.value = undefined;
  draft.value = undefined;
  saved.value = false;
}

async function reload() {
  if (save.busy.value || save.uncertain.value) return;
  clear();
  globalDenied.value = '';
  save.dismiss();
  await view.reload();
  if (view.data.value) adopt(view.data.value);
}

async function submit() {
  if (!body.value || !valid.value || !dirty.value || locked.value) return;
  saved.value = false;
  const policy = await save.run('resource-upload-policy', body.value, api.put);
  if (policy) {
    adopt(policy);
    saved.value = true;
  }
}

async function retry() {
  const policy = await save.retry() as undefined | UploadPolicy;
  if (policy) {
    adopt(policy);
    saved.value = true;
  }
}

onMounted(reload);
useLeaveGuard(() => {
  if (save.uncertain.value || purposesEdits.value === 'uncertain') return t('page.common.leaveUncertain');
  return dirty.value || save.busy.value || purposesEdits.value === 'unsaved' ? t('page.common.leaveUnsaved') : '';
});
</script>

<template>
  <AdminPage :title="t('resourcePolicy.title')" :description="t('resourcePolicy.description')">
    <Card v-if="showGlobalCard" :bordered="false">
      <Alert v-if="globalDenied" :message="errorText(globalDenied)" type="error" role="alert" show-icon />
      <template v-else>
        <LoadState :status="view.status.value" :error="view.error.value" @retry="reload">
          <form v-if="draft" class="grid min-w-0 max-w-2xl gap-4" novalidate @submit.prevent="submit">
            <fieldset
              v-for="group in groups"
              :key="group.heading"
              class="grid min-w-0 gap-4 rounded border p-4"
              :disabled="locked"
            >
              <legend class="px-1 font-medium">{{ t(group.heading) }}</legend>
              <div v-if="group.fields === uploadFields" class="grid min-w-0 gap-1">
                <label for="resource-policy-types">{{ t('resourcePolicy.allowedTypes') }}</label>
                <Select
                  id="resource-policy-types"
                  v-model:value="draft.allowed_types"
                  mode="multiple"
                  :options="options"
                  :disabled="locked"
                  :aria-invalid="draft.allowed_types.length === 0"
                  class="w-full min-w-0"
                />
              </div>
              <div
                class="grid min-w-0 gap-4"
                :class="{ 'sm:grid-cols-2': group.fields === packageFields }"
              >
                <div v-for="field in group.fields" :key="field.key" class="grid min-w-0 gap-1">
                  <label :for="`resource-policy-${field.id}`">{{ t(field.label) }}</label>
                  <input
                    :id="`resource-policy-${field.id}`"
                    v-model="draft[field.key]"
                    :disabled="locked"
                    :min="policyBounds[field.key].minimum / field.unit"
                    :max="maxFor(field) / field.unit"
                    :step="field.unit === 1 ? 1 : 'any'"
                    :aria-invalid="!fieldValid(field)"
                    :aria-describedby="!valid ? 'resource-policy-invalid' : `resource-policy-change-${field.id}`"
                    class="ant-input w-full min-w-0 disabled:cursor-not-allowed disabled:opacity-60"
                    type="number"
                  />
                  <NumberChange
                    v-if="fieldValid(field)"
                    :id="`resource-policy-change-${field.id}`"
                    :before="active && active[field.key] / field.unit"
                    :after="draft[field.key]"
                  />
                </div>
              </div>
            </fieldset>
            <p v-if="!valid" id="resource-policy-invalid" role="alert" class="text-destructive text-sm">
              {{ t('resourcePolicy.invalid') }}
            </p>
            <div class="flex flex-wrap gap-3">
              <Button type="primary" html-type="submit" :loading="save.busy.value" :disabled="!valid || !dirty || locked">
                {{ t('page.common.save') }}
              </Button>
              <Button v-if="conflict" html-type="button" @click="reload">
                {{ t('resourcePolicy.reloadCurrent') }}
              </Button>
            </div>
          </form>
        </LoadState>
        <div v-if="save.error.value || saved" class="mt-3 max-w-2xl">
          <MutationAlert
            :busy="save.busy.value"
            :error="save.error.value"
            :success="saved && !dirty ? t('page.common.saved') : ''"
            :uncertain="save.uncertain.value"
            @retry="retry"
          />
        </div>
      </template>
    </Card>
    <div class="mt-4">
      <UploadPurposePolicyCard @access="purposesAllowed = $event" @edit-state="purposesEdits = $event" />
    </div>
  </AdminPage>
</template>
