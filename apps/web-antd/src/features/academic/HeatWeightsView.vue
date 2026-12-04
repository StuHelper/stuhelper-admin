<script setup lang="ts">
import type { components } from '#/api/reviews.gen';

import { computed, onMounted, ref } from 'vue';

import { useI18n } from '@vben/locales';

import { Button, Card, Form, FormItem, InputNumber } from 'ant-design-vue';

import { schemaOf } from '#/shared/api/schema';
import { useAsync, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import contract from '../../../../../contracts/reviews.openapi.json';

type Settings = components['schemas']['HeatWeightSettings'];
type Field = keyof Settings['weights'];

const { t } = useI18n();
const http = useHttp();
const parse = schemaOf<Settings>(contract.components.schemas, 'HeatWeightSettings');
const path = '/api/v1/reviews/admin/heat-weights';
const loaded = useAsync((signal) => http.json(path, parse, { signal }));
const current = ref<Settings>();
const fields = ['view_weight', 'favorite_weight', 'review_weight', 'interaction_weight'] as const;
const maximumWeight = 1_000_000;
const weights = ref<Partial<Settings['weights']>>({});
const saved = ref(false);
const update = useMutation({
  onDenied: () => {
    current.value = undefined;
    void load();
  },
});
const busy = computed(() => update.busy.value || update.uncertain.value);
const changed = computed(() => !!current.value && fields.some((field) => weights.value[field] !== current.value?.weights[field]));
const validWeights = computed<Settings['weights'] | undefined>(() => {
  const { view_weight, favorite_weight, review_weight, interaction_weight } = weights.value;
  if (view_weight === undefined || favorite_weight === undefined || review_weight === undefined || interaction_weight === undefined) return undefined;
  const numbers = [view_weight, favorite_weight, review_weight, interaction_weight];
  if (numbers.some((weight) => !Number.isFinite(weight) || weight < 0 || weight > maximumWeight)) return undefined;
  if (view_weight === 0 && favorite_weight === 0 && review_weight === 0) return undefined;
  return { view_weight, favorite_weight, review_weight, interaction_weight };
});

useLeaveGuard(() => update.uncertain.value ? t('page.common.leaveUncertain') : (changed.value || update.busy.value ? t('page.common.leaveUnsaved') : ''));

function changeField(field: Field, value: null | number | string) {
  weights.value[field] = typeof value === 'number' ? value : undefined;
}

function apply(value: Settings) {
  current.value = value;
  weights.value = { ...value.weights };
}

async function load() {
  current.value = undefined;
  weights.value = {};
  await loaded.reload();
  if (loaded.data.value) apply(loaded.data.value);
}

function reload() {
  update.dismiss();
  saved.value = false;
  void load();
}

onMounted(load);

async function save() {
  if (!current.value || !changed.value || !validWeights.value || busy.value) return;
  const body: Settings = { revision: current.value.revision, weights: validWeights.value };
  saved.value = false;
  const result = await update.run('heat-weights', body, (value, key) => http.json(path, parse, { method: 'PUT', body: value, key }));
  if (result) {
    apply(result);
    saved.value = true;
  }
}

async function retry() {
  const result = await update.retry() as Settings | undefined;
  if (result) {
    apply(result);
    saved.value = true;
  }
}
</script>

<template>
  <AdminPage :title="t('heatWeights.title')" :description="t('heatWeights.intro')">
    <Card :bordered="false" class="max-w-2xl">
      <LoadState v-if="!current" :status="loaded.status.value" :error="loaded.error.value" @retry="reload" />
      <Form v-else layout="vertical" @submit.prevent="save">
        <div class="grid gap-x-4 sm:grid-cols-2">
          <FormItem
            v-for="field in fields" :key="field"
            :label="t(`heatWeights.${field}`)" :html-for="`heat-${field}`"
          >
            <InputNumber
              :id="`heat-${field}`" :value="weights[field]" @update:value="changeField(field, $event)"
              style="width: 100%" :min="0" :max="maximumWeight" :step="0.1" :disabled="busy"
            />
          </FormItem>
        </div>
        <p v-if="changed && !validWeights" role="status" class="mb-3 text-sm">{{ t('heatWeights.invalid') }}</p>
        <MutationAlert
          :busy="update.busy.value" :error="update.error.value" :uncertain="update.uncertain.value"
          :success="saved ? t('page.common.saved') : ''" @retry="retry"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="busy || !changed || !validWeights">{{ t('page.common.save') }}</Button>
          <Button v-if="update.error.value === 'conflict'" :disabled="busy" @click="reload">{{ t('heatWeights.reload') }}</Button>
        </div>
      </Form>
    </Card>
  </AdminPage>
</template>
