<script setup lang="ts">
import type { LifecyclePolicy } from './quota-api';

import type { ApiError } from '#/shared/api/errors';

import { computed, onMounted, ref, shallowRef, watchEffect, useId } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import LoadState from '#/shared/ui/LoadState.vue';
import NumberChange from '#/shared/ui/NumberChange.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { lifecycleBounds, useMediaLifecycleApi } from './quota-api';
const _instanceId = useId();

const emit = defineEmits<{
  denied: [cause: ApiError];
  editState: [value: 'clean' | 'uncertain' | 'unsaved'];
}>();
const fields = [
  { key: 'upload_ttl_seconds', label: 'mediaLifecycle.upload' },
  { key: 'unreferenced_ttl_seconds', label: 'mediaLifecycle.unreferenced' },
  { key: 'pending_approval_ttl_seconds', label: 'mediaLifecycle.pending' },
] as const;
type Field = (typeof fields)[number]['key'];

const { t } = useI18n();
const api = useMediaLifecycleApi();
const current = shallowRef<LifecyclePolicy>();
const draft = ref<Record<Field, '' | number>>();
const saved = ref(false);
const denied = (cause: ApiError) => emit('denied', cause);
const load = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "media", "LifecyclePolicyCard", "load", _instanceId], api.get, { onDenied: denied });
const write = useMutation({ onDenied: denied });
const conflict = computed(() => write.error.value === 'conflict');
const locked = computed(() => write.busy.value || write.uncertain.value || conflict.value);
const dirty = computed(() => fields.some(({ key }) => draft.value?.[key] !== current.value?.[key]));
const bounded = computed(() => fields.every(({ key }) => isBounded(key)));
const ordered = computed(() => {
  const value = draft.value;
  return !!value
    && Number(value.upload_ttl_seconds) <= Number(value.unreferenced_ttl_seconds)
    && Number(value.unreferenced_ttl_seconds) <= Number(value.pending_approval_ttl_seconds);
});

function isBounded(key: Field) {
  const value = draft.value?.[key];
  const { minimum, maximum } = lifecycleBounds[key];
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function adopt(policy: LifecyclePolicy | undefined) {
  if (!policy) return;
  current.value = policy;
  draft.value = {
    upload_ttl_seconds: policy.upload_ttl_seconds,
    unreferenced_ttl_seconds: policy.unreferenced_ttl_seconds,
    pending_approval_ttl_seconds: policy.pending_approval_ttl_seconds,
  };
}

async function reload() {
  if (write.busy.value || write.uncertain.value) return;
  current.value = undefined;
  draft.value = undefined;
  saved.value = false;
  write.dismiss();
  await load.reload();
  adopt(load.data.value);
}

function recordSaved(policy: LifecyclePolicy | undefined) {
  if (!policy) return;
  adopt(policy);
  saved.value = true;
}

async function submit() {
  const value = draft.value;
  if (!current.value || !value || !bounded.value || !ordered.value || !dirty.value || locked.value) return;
  saved.value = false;
  recordSaved(await write.run('media-lifecycle-policy', {
    revision: current.value.revision,
    upload_ttl_seconds: Number(value.upload_ttl_seconds),
    unreferenced_ttl_seconds: Number(value.unreferenced_ttl_seconds),
    pending_approval_ttl_seconds: Number(value.pending_approval_ttl_seconds),
  }, api.put));
}

async function retry() {
  recordSaved(await write.retry() as LifecyclePolicy | undefined);
}

watchEffect(() => {
  if (write.uncertain.value) {
    emit('editState', 'uncertain');
  } else {
    emit('editState', dirty.value || write.busy.value ? 'unsaved' : 'clean');
  }
});
onMounted(reload);
</script>

<template>
  <Card :bordered="false">
    <h2 id="media-lifecycle-heading" class="mb-1 text-base font-semibold">{{ t('mediaLifecycle.title') }}</h2>
    <p class="text-muted-foreground mb-4">{{ t('mediaLifecycle.description') }}</p>
    <LoadState :status="load.status.value" :error="load.error.value" @retry="reload">
      <form
        v-if="draft"
        aria-labelledby="media-lifecycle-heading"
        class="grid min-w-0 max-w-2xl gap-4"
        novalidate
        @submit.prevent="submit"
      >
        <fieldset aria-labelledby="media-lifecycle-heading" class="grid min-w-0 gap-4 sm:grid-cols-2" :disabled="locked">
          <div v-for="field in fields" :key="field.key" class="grid min-w-0 content-start gap-1">
            <label :for="`media-lifecycle-${field.key}`">{{ t(field.label) }}</label>
            <input
              :id="`media-lifecycle-${field.key}`"
              v-model="draft[field.key]"
              :aria-describedby="`media-lifecycle-range media-lifecycle-change-${field.key}${bounded && !ordered ? ' media-lifecycle-order' : ''}`"
              :aria-invalid="!isBounded(field.key)"
              :max="lifecycleBounds[field.key].maximum"
              :min="lifecycleBounds[field.key].minimum"
              class="min-h-[44px] w-full min-w-0 rounded-md border border-muted-foreground/70 bg-background px-3 text-foreground focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-destructive"
              dir="ltr"
              inputmode="numeric"
              step="1"
              type="number"
            />
            <NumberChange v-if="isBounded(field.key)" :id="`media-lifecycle-change-${field.key}`" :before="current?.[field.key]" :after="draft[field.key]" />
          </div>
        </fieldset>
        <p id="media-lifecycle-range" class="text-sm" :class="bounded ? 'text-muted-foreground' : 'text-destructive'">{{ t('mediaLifecycle.range') }}</p>
        <p v-if="bounded && !ordered" id="media-lifecycle-order" class="text-destructive text-sm" role="status">{{ t('mediaLifecycle.order') }}</p>
        <div class="flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="!bounded || !ordered || !dirty || locked" :loading="write.busy.value">
            {{ t('page.common.save') }}
          </Button>
          <Button v-if="conflict" @click="reload">{{ t('mediaLifecycle.reloadCurrent') }}</Button>
        </div>
        <MutationAlert
          :busy="write.busy.value"
          :error="write.error.value"
          :success="saved ? t('page.common.saved') : ''"
          :uncertain="write.uncertain.value"
          @retry="retry"
        />
      </form>
    </LoadState>
  </Card>
</template>
