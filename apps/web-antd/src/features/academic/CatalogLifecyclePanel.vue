<script setup lang="ts">
import type { CatalogObject, MergeInput, MergePreview } from './api';

import { computed, ref, shallowRef, watch } from 'vue';

import { useI18n } from '@vben/locales';

import {
  Alert,
  Button,
  Card,
  Form,
  FormItem,
  Space,
} from 'ant-design-vue';

import { errorCode } from '#/shared/api/errors';
import { useMutation } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useAcademicAdmin } from './api';
import CatalogObjectSelect from './CatalogObjectSelect.vue';

const props = defineProps<{
  entry: CatalogObject;
  externalBusy?: boolean;
}>();

const emit = defineEmits<{
  applied: [result: CatalogObject, message: 'page.catalog.merged' | 'page.common.saved'];
  denied: [];
  state: [busy: boolean, uncertain: boolean, dirty: boolean];
}>();

const { t } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const api = useAcademicAdmin();
const lifecycle = useMutation({ onDenied: () => emit('denied') });

const target = ref('');
const plan = shallowRef<MergePreview>();
const planError = ref('');
const previewing = ref(false);
const intent = ref<'merge' | 'state'>('merge');

const busy = computed(
  () => !!props.externalBusy || previewing.value || lifecycle.busy.value || lifecycle.uncertain.value,
);
const targetObject = shallowRef<CatalogObject>();

watch(
  () => props.entry.id,
  () => {
    target.value = '';
    targetObject.value = undefined;
    plan.value = undefined;
    planError.value = '';
    lifecycle.dismiss();
  },
);
watch([target, () => props.entry.revision], () => {
  plan.value = undefined;
  planError.value = '';
});
watch(
  [() => lifecycle.busy.value, () => lifecycle.uncertain.value, target, previewing],
  () =>
    emit(
      'state',
      lifecycle.busy.value || previewing.value,
      lifecycle.uncertain.value,
      !!target.value,
    ),
  { immediate: true },
);

function mergeInput(): MergeInput {
  return {
    target_id: target.value,
    source_revision: props.entry.revision,
    target_revision: targetObject.value?.revision ?? 0,
  };
}

async function previewMerge() {
  if (busy.value || !targetObject.value) return;
  const id = props.entry.id;
  const input = mergeInput();
  planError.value = '';
  previewing.value = true;
  try {
    const preview = await api.previewMerge(id, input, crypto.randomUUID());
    if (props.entry.id === id && props.entry.revision === input.source_revision)
      plan.value = preview;
  } catch (error) {
    if (props.entry.id === id) planError.value = errorCode(error);
  } finally {
    previewing.value = false;
  }
}

async function apply(action: 'merge' | 'state') {
  const object = props.entry;
  intent.value = action;
  const result =
    action === 'merge'
      ? await lifecycle.run(
          `merge:${object.id}`,
          { ...mergeInput(), preview_token: plan.value?.preview_token },
          (value, key) => api.merge(object.id, value, key),
        )
      : await lifecycle.run(
          `state:${object.id}`,
          {
            revision: object.revision,
            inactive: !object.inactive,
          },
          (value, key) => api.setState(object.id, value, key),
        );
  if (result) done(result);
}

async function retryLifecycle() {
  const result = await lifecycle.retry();
  if (result) done(result as CatalogObject);
}

function done(result: CatalogObject) {
  target.value = '';
  targetObject.value = undefined;
  plan.value = undefined;
  emit('applied', result, intent.value === 'merge' ? 'page.catalog.merged' : 'page.common.saved');
}
</script>

<template>
  <div>
    <Alert
      class="mb-4"
      type="info"
      show-icon
      :message="t('page.catalog.mergeHint')"
    />
    <Form layout="vertical">
      <FormItem :label="t('page.catalog.mergeTarget')" html-for="catalogview-field-8">
        <CatalogObjectSelect
          input-id="catalogview-field-8"
          :model-value="target"
          :school-id="entry.school_id"
          :kind="entry.kind === 'teacher' ? 'teacher' : 'course'"
          :exclude-id="entry.id"
          :disabled="busy"
          :placeholder="t('page.common.choose')"
          admin
          include-inactive
          @update:model-value="target = $event ?? ''"
          @select-object="targetObject = $event"
        />
      </FormItem>
    </Form>
    <div v-if="plan" class="mb-4 grid gap-3 md:grid-cols-2">
      <Card
        v-for="(record, index) in [plan.source, plan.target]"
        :key="record.id"
        size="small"
        :title="
          t(
            index === 0
              ? 'page.catalog.mergeSource'
              : 'page.catalog.mergeTarget',
          )
        "
      >
        <p class="font-semibold">{{ record.name }}</p>
        <p class="text-muted-foreground text-sm">
          {{ t('page.common.revisionValue', { value: record.revision }) }}
        </p>
        <p v-if="record.biography" class="text-sm">
          {{ record.biography }}
        </p>
      </Card>
      <p class="text-sm md:col-span-2">
        {{
          t('page.catalog.mergeAliases', {
            count: format.number(plan.aliases),
          })
        }}
      </p>
    </div>
    <p v-if="planError" class="text-destructive mb-2" role="alert">
      {{ errorText(planError) }}
    </p>
    <MutationAlert
      :busy="lifecycle.busy.value"
      :error="lifecycle.error.value"
      :uncertain="lifecycle.uncertain.value"
      @retry="retryLifecycle"
    />
    <Space class="mt-4" wrap>
      <Button
        :loading="previewing"
        :disabled="busy || !targetObject"
        @click="previewMerge"
      >
        {{ t('page.catalog.previewMerge') }}
      </Button>
      <Button
        v-if="plan"
        type="primary"
        :loading="lifecycle.busy.value"
        :disabled="busy"
        @click="apply('merge')"
      >
        {{ t('page.catalog.confirmMerge') }}
      </Button>
      <Button
        :danger="!entry.inactive"
        :loading="lifecycle.busy.value"
        :disabled="busy"
        @click="apply('state')"
      >
        {{
          t(entry.inactive ? 'page.catalog.activate' : 'page.catalog.deactivate')
        }}
      </Button>
    </Space>
  </div>
</template>
