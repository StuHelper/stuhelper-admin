<script setup lang="ts">
import NumberChange from '#/shared/ui/NumberChange.vue';
import type { PurposePolicy, PurposePolicyView } from './quota-api';

import type { ApiError } from '#/shared/api/errors';

import { computed, onMounted, reactive, ref, shallowRef, watchEffect, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Select } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useMediaPurposePolicyApi } from './quota-api';
const _instanceId = useId();

interface Draft {
  allowed_types: string[];
  max_size_mib: '' | number;
}

const emit = defineEmits<{
  denied: [cause: ApiError];
  editState: [value: 'clean' | 'uncertain' | 'unsaved'];
}>();

const MiB = 1024 * 1024;
const typeNames: Record<string, string> = {
  'application/pdf': 'PDF',
  'application/zip': 'ZIP',
  'application/x-gzip': 'GZIP',
  'image/avif': 'AVIF',
  'image/gif': 'GIF',
  'image/jpeg': 'JPEG',
  'image/png': 'PNG',
  'image/webp': 'WebP',
  'text/plain': 'TXT',
};
const knownPurposes = new Set(['profile_avatar', 'community_post_image', 'boya_material_image']);

const { t } = useI18n();
const format = useFormat();
const api = useMediaPurposePolicyApi();
const items = shallowRef<PurposePolicyView[]>([]);
const selectedPurpose = ref('');
const drafts = reactive(new Map<string, Draft>());
const unavailable = ref(false);
const saved = ref(false);
const denied = (cause: ApiError) => emit('denied', cause);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "media", "PurposePolicyCard", "load", _instanceId], api.list, { onDenied: denied });
const write = useMutation({ onDenied: denied });

const selected = computed(() => items.value.find((item) => item.purpose === selectedPurpose.value));
const currentDraft = computed(() => (selected.value ? drafts.get(selected.value.purpose) : undefined));
const conflict = computed(() => write.error.value === 'conflict');
const locked = computed(() => write.busy.value || write.uncertain.value || conflict.value);

const purposeOptions = computed(() => items.value.map((item) => ({
  value: item.purpose,
  label: purposeLabel(item.purpose),
})));

const typeOptions = computed(() => (selected.value?.limits.allowed_types ?? []).map((value) => ({
  value,
  label: typeNames[value] ?? value,
})));

function purposeLabel(purpose: string) {
  return knownPurposes.has(purpose) ? t(`mediaPurposePolicy.purposes.${purpose}`) : purpose;
}

function wireBytes(value: '' | number) {
  if (value === '') return Number.NaN;
  const scaled = value * MiB;
  const rounded = Math.round(scaled);
  return Math.abs(scaled - rounded) < 1e-8 ? rounded : scaled;
}

function draftFor(item: PurposePolicyView): Draft {
  return {
    allowed_types: [...item.policy.allowed_types],
    max_size_mib: item.policy.max_size / MiB,
  };
}

function isItemDirty(item: PurposePolicyView) {
  const edit = drafts.get(item.purpose);
  if (!edit) return false;
  const bytes = wireBytes(edit.max_size_mib);
  return bytes !== item.policy.max_size
    || edit.allowed_types.toSorted().join(',') !== item.policy.allowed_types.toSorted().join(',');
}

const body = computed<PurposePolicy | undefined>(() => {
  const item = selected.value;
  const edit = currentDraft.value;
  if (!item || !edit) return;
  return {
    revision: item.policy.revision,
    allowed_types: edit.allowed_types.toSorted(),
    max_size: wireBytes(edit.max_size_mib),
  };
});

const dirty = computed(() => (selected.value ? isItemDirty(selected.value) : false));
const anyDirty = computed(() => items.value.some((item) => isItemDirty(item)));

const sizeValid = computed(() => {
  const item = selected.value;
  const value = body.value?.max_size;
  return !!item && value !== undefined && Number.isSafeInteger(value) && value >= 1 && value <= item.limits.max_size;
});

const typesValid = computed(() => {
  const item = selected.value;
  const types = body.value?.allowed_types;
  return !!item && !!types && types.length > 0 && types.every((type) => item.limits.allowed_types.includes(type));
});

const valid = computed(() => sizeValid.value && typesValid.value);

function selectPurpose(value: unknown) {
  if (typeof value !== 'string' || locked.value || !items.value.some((item) => item.purpose === value)) return;
  selectedPurpose.value = value;
  saved.value = false;
  write.dismiss();
}

function updateTypes(value: unknown) {
  const item = selected.value;
  if (!item || !Array.isArray(value) || locked.value) return;
  const existing = drafts.get(item.purpose) ?? draftFor(item);
  drafts.set(item.purpose, { ...existing, allowed_types: value.filter((entry): entry is string => typeof entry === 'string') });
  saved.value = false;
}

function updateSize(event: Event) {
  const item = selected.value;
  if (!item || locked.value) return;
  const raw = (event.target as HTMLInputElement).value;
  const parsed: '' | number = raw === '' ? '' : Number(raw);
  const existing = drafts.get(item.purpose) ?? draftFor(item);
  drafts.set(item.purpose, { ...existing, max_size_mib: parsed });
  saved.value = false;
}

function adoptAll(list: PurposePolicyView[]) {
  items.value = list;
  drafts.clear();
  for (const item of list) drafts.set(item.purpose, draftFor(item));
  if (!list.some((item) => item.purpose === selectedPurpose.value)) {
    selectedPurpose.value = list[0]?.purpose ?? '';
  }
}

async function reload() {
  if (write.busy.value || write.uncertain.value) return;
  unavailable.value = false;
  saved.value = false;
  write.dismiss();
  await load.reload();
  const result = load.data.value;
  if (!result) {
    if (load.error.value === 'not_found') unavailable.value = true;
    return;
  }
  adoptAll(result.items);
}

function accept(updated: PurposePolicyView | undefined) {
  if (!updated) return;
  items.value = items.value.map((item) => (item.purpose === updated.purpose ? updated : item));
  drafts.set(updated.purpose, draftFor(updated));
  saved.value = true;
}

async function submit() {
  const item = selected.value;
  if (!item || !body.value || !valid.value || !dirty.value || locked.value) return;
  saved.value = false;
  accept(await write.run(`media-purpose-policy:${item.purpose}`, body.value, (value, key) =>
    api.put(item.purpose, value, key)));
}

async function retry() {
  accept(await write.retry() as PurposePolicyView | undefined);
}

watchEffect(() => {
  if (write.uncertain.value) {
    emit('editState', 'uncertain');
  } else {
    emit('editState', anyDirty.value || write.busy.value ? 'unsaved' : 'clean');
  }
});

onMounted(reload);
</script>

<template>
  <Card v-if="!unavailable" :bordered="false" data-testid="media-purpose-policy">
    <h2 id="media-purpose-policy-heading" class="mb-1 text-base font-semibold">
      {{ t('mediaPurposePolicy.title') }}
    </h2>
    <p class="text-muted-foreground mb-4">{{ t('mediaPurposePolicy.description') }}</p>
    <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
      <p v-if="items.length === 0" class="text-muted-foreground text-sm">
        {{ t('mediaPurposePolicy.empty') }}
      </p>
      <form
        v-else-if="selected && currentDraft"
        aria-labelledby="media-purpose-policy-heading"
        class="grid min-w-0 max-w-2xl gap-4"
        novalidate
        @submit.prevent="submit"
      >
        <div class="grid min-w-0 gap-1">
          <label for="media-purpose-select">{{ t('mediaPurposePolicy.purpose') }}</label>
          <Select
            id="media-purpose-select"
            :value="selectedPurpose"
            :options="purposeOptions"
            :disabled="locked || items.length <= 1"
            class="w-full min-w-0"
            @change="selectPurpose"
          />
        </div>
        <div class="grid min-w-0 gap-1">
          <label for="media-purpose-types">{{ t('mediaPurposePolicy.allowedTypes') }}</label>
          <Select
            id="media-purpose-types"
            mode="multiple"
            :value="currentDraft.allowed_types"
            :options="typeOptions"
            :disabled="locked"
            :aria-invalid="!typesValid"
            class="w-full min-w-0"
            @change="updateTypes"
          />
        </div>
        <div class="grid min-w-0 content-start gap-1">
          <label for="media-purpose-max-size">{{ t('mediaPurposePolicy.maxSize') }}</label>
          <input
            id="media-purpose-max-size"
            :value="currentDraft.max_size_mib"
            :disabled="locked"
            :min="1 / MiB"
            :max="selected.limits.max_size / MiB"
            aria-describedby="media-purpose-max-size-limit"
            :aria-invalid="!sizeValid"
            class="min-h-[44px] w-full min-w-0 rounded-md border border-muted-foreground/70 bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive"
            dir="ltr"
            inputmode="decimal"
            step="any"
            type="number"
            @input="updateSize"
          />
          <div id="media-purpose-max-size-limit" class="text-muted-foreground text-sm">
            <NumberChange v-if="sizeValid" :before="selected.policy.max_size / MiB" :after="currentDraft.max_size_mib" />
            {{ t('mediaPurposePolicy.ceiling', { value: format.number(selected.limits.max_size / MiB, { maximumFractionDigits: 6 }) }) }}
          </div>
        </div>
        <p v-if="!valid" class="text-destructive text-sm" role="status">{{ t('mediaPurposePolicy.invalid') }}</p>
        <div class="flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="!valid || !dirty || locked" :loading="write.busy.value">
            {{ t('page.common.save') }}
          </Button>
          <Button v-if="conflict" html-type="button" @click="reload">
            {{ t('mediaPurposePolicy.reloadCurrent') }}
          </Button>
        </div>
        <MutationAlert
          :busy="write.busy.value"
          :error="write.error.value"
          :success="saved && !dirty ? t('page.common.saved') : ''"
          :uncertain="write.uncertain.value"
          @retry="retry"
        />
      </form>
    </LoadState>
  </Card>
</template>
