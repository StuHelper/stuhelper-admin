<script setup lang="ts">
import type { UploadPurposeView } from './policy-api';

import { computed, onMounted, reactive, ref, shallowRef, watchEffect, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Select, Tag } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useHttp } from '#/shared/session';
import { loadSchoolCandidates } from '#/shared/ui/admin-candidates';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useResourceUploadPurposeApi } from './policy-api';
const _instanceId = useId();

const emit = defineEmits<{
  access: [allowed: boolean];
  editState: [value: 'clean' | 'uncertain' | 'unsaved'];
}>();

const { t } = useI18n();
const http = useHttp();
const api = useResourceUploadPurposeApi();
const items = shallowRef<UploadPurposeView[]>([]);
const drafts = reactive(new Map<string, string>());
const schoolNames = shallowRef<ReadonlyMap<string, string>>(new Map());
const denied = ref(false);
const activeKey = ref('');
const savedKey = ref('');
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "resources", "UploadPurposePolicyCard", "load", _instanceId], api.list, { onDenied: deny });
const write = useMutation({ onDenied: deny });
const conflict = computed(() => write.error.value === 'conflict');
const busy = computed(() => write.busy.value || write.uncertain.value);

function rowKey(item: Pick<UploadPurposeView, 'access' | 'school_id'>) {
  return `${item.school_id}:${item.access}`;
}

function selectedPurpose(item: UploadPurposeView) {
  return drafts.get(rowKey(item)) ?? item.purpose;
}

function isRowDirty(item: UploadPurposeView) {
  const chosen = drafts.get(rowKey(item));
  return chosen !== undefined && chosen !== item.purpose && item.candidates.includes(chosen);
}

const hasDirty = computed(() => items.value.some((item) => isRowDirty(item)));

function schoolLabel(schoolId: string) {
  return schoolNames.value.get(schoolId) ?? schoolId;
}

function clear() {
  load.clear();
  write.dismiss();
  items.value = [];
  drafts.clear();
  activeKey.value = '';
  savedKey.value = '';
}

function deny() {
  denied.value = true;
  clear();
  emit('access', false);
}

async function loadSchools(signal: AbortSignal) {
  try {
    const result = await loadSchoolCandidates(http, 'resources.manage', signal);
    schoolNames.value = new Map(result.items.map((item) => [item.value, item.label]));
  } catch {
    // Fallback to server-provided school_id when school options are unavailable.
  }
}

async function reload() {
  if (busy.value) return;
  denied.value = false;
  savedKey.value = '';
  activeKey.value = '';
  write.dismiss();
  const controller = new AbortController();
  const schoolsTask = loadSchools(controller.signal);
  await load.reload();
  controller.abort();
  await schoolsTask;
  const result = load.data.value;
  if (!result) {
    if (load.error.value === 'not_found') deny();
    return;
  }
  items.value = result.items;
  drafts.clear();
  emit('access', true);
}

function onSelect(item: UploadPurposeView, value: unknown) {
  if (typeof value !== 'string' || busy.value || conflict.value) return;
  const key = rowKey(item);
  if (value === item.purpose) drafts.delete(key);
  else drafts.set(key, value);
  if (savedKey.value === key) savedKey.value = '';
}

function accept(updated: undefined | UploadPurposeView) {
  if (!updated || denied.value) return;
  const key = rowKey(updated);
  items.value = items.value.map((item) => (rowKey(item) === key ? updated : item));
  drafts.delete(key);
  activeKey.value = key;
  savedKey.value = key;
}

async function submit(item: UploadPurposeView) {
  const key = rowKey(item);
  const purpose = drafts.get(key);
  if (!purpose || !isRowDirty(item) || busy.value || conflict.value) return;
  activeKey.value = key;
  savedKey.value = '';
  const body = { revision: item.revision, purpose };
  accept(await write.run(`resource-upload-purpose:${key}`, body, (value, idempotencyKey) =>
    api.put(item.school_id, item.access, value, idempotencyKey)));
}

async function retry() {
  accept(await write.retry() as undefined | UploadPurposeView);
}

watchEffect(() => {
  if (denied.value) {
    emit('editState', 'clean');
  } else if (write.uncertain.value) {
    emit('editState', 'uncertain');
  } else {
    emit('editState', hasDirty.value || write.busy.value ? 'unsaved' : 'clean');
  }
});

onMounted(reload);
</script>

<template>
  <Card v-if="!denied" :bordered="false" data-testid="resource-upload-purposes">
    <h2 id="resource-upload-purposes-heading" class="mb-1 text-base font-semibold">
      {{ t('resourceUploadPurposes.title') }}
    </h2>
    <p class="text-muted-foreground mb-4">{{ t('resourceUploadPurposes.description') }}</p>
    <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
      <p v-if="items.length === 0" class="text-muted-foreground text-sm">
        {{ t('resourceUploadPurposes.empty') }}
      </p>
      <div v-else class="grid min-w-0 max-w-2xl gap-4">
        <form
          v-for="item in items"
          :key="rowKey(item)"
          :aria-label="`${schoolLabel(item.school_id)} · ${t(`resourceUploadPurposes.access.${item.access}`)}`"
          class="grid min-w-0 gap-3 rounded border p-4"
          novalidate
          @submit.prevent="submit(item)"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{{ schoolLabel(item.school_id) }}</span>
            <Tag :color="item.access === 'restricted' ? 'orange' : 'blue'">
              {{ t(`resourceUploadPurposes.access.${item.access}`) }}
            </Tag>
          </div>
          <div class="grid min-w-0 gap-1">
            <label :for="`upload-purpose-${item.school_id}-${item.access}`">
              {{ t('resourceUploadPurposes.purpose') }}
            </label>
            <Select
              :id="`upload-purpose-${item.school_id}-${item.access}`"
              :value="selectedPurpose(item)"
              :options="item.candidates.map((candidate) => ({ value: candidate, label: candidate }))"
              :disabled="busy || conflict || item.candidates.length <= 1"
              class="w-full min-w-0"
              @change="(value) => onSelect(item, value)"
            />
            <p v-if="item.candidates.length <= 1" class="text-muted-foreground text-xs">
              {{ t('resourceUploadPurposes.singleCandidate') }}
            </p>
          </div>
          <div v-if="item.candidates.length > 1" class="flex flex-wrap gap-2">
            <Button
              type="primary"
              html-type="submit"
              :loading="write.busy.value && activeKey === rowKey(item)"
              :disabled="!isRowDirty(item) || busy || conflict"
            >
              {{ t('page.common.save') }}
            </Button>
            <Button v-if="conflict && activeKey === rowKey(item)" html-type="button" @click="reload">
              {{ t('resourceUploadPurposes.reloadCurrent') }}
            </Button>
          </div>
          <MutationAlert
            v-if="activeKey === rowKey(item) && (write.error.value || write.uncertain.value || savedKey === rowKey(item))"
            :busy="write.busy.value"
            :error="write.error.value"
            :success="savedKey === rowKey(item) && !isRowDirty(item) ? t('page.common.saved') : ''"
            :uncertain="write.uncertain.value"
            @retry="retry"
          />
        </form>
      </div>
    </LoadState>
  </Card>
</template>
