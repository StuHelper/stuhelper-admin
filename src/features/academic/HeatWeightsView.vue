<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { components } from '@stuhelper/sdk/generated/reviews';

import { computed, onMounted, ref } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, Card, Form, FormItem } from 'ant-design-vue';

import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { reviewsSchemas } from '#/shared/api/schemas/reviews';

type Settings = components['schemas']['HeatWeightSettings'];
type Field = keyof Settings['weights'];

const { t } = useI18n();
const http = useHttp();
const parse = parseSchema<Settings>(reviewsSchemas, 'HeatWeightSettings');
const path = '/api/v1/reviews/admin/heat-weights';
const loaded = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "HeatWeightsView", "loaded"], (signal) => http.json(`${path}?include_window=true`, parse, { signal }));
const current = ref<Settings>();
const fields = ['view_weight', 'favorite_weight', 'review_weight', 'interaction_weight'] as const;
const maximumWeight = 1_000_000;
const weights = ref<Partial<Settings['weights']>>({});
const windowDays = ref<number>();
const saved = ref(false);
const update = useMutation({
  onDenied: () => {
    current.value = undefined;
    void load();
  },
});
const busy = computed(() => update.busy.value || update.uncertain.value);
const maximumWindowDays = computed(() => Math.max(current.value?.window_days ?? 0, current.value?.verified_window_days ?? 0));
const changedWindow = computed(() => current.value?.window_days !== undefined && windowDays.value !== current.value.window_days);
const changed = computed(() => !!current.value && (changedWindow.value || fields.some((field) => weights.value[field] !== current.value?.weights[field])));
const validWindow = computed(() => current.value?.window_days === undefined ||
  (windowDays.value !== undefined && Number.isInteger(windowDays.value) && windowDays.value >= 1 && windowDays.value <= maximumWindowDays.value));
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
  windowDays.value = value.window_days;
}

async function load() {
  current.value = undefined;
  weights.value = {};
  windowDays.value = undefined;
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
  if (!current.value || !changed.value || !validWeights.value || !validWindow.value || busy.value) return;
  const body: Settings = { revision: current.value.revision, weights: validWeights.value };
  if (changedWindow.value && windowDays.value !== undefined) body.window_days = windowDays.value;
  saved.value = false;
  const result = await update.run('heat-weights', body, (value, key) => http.json(path, parse, { method: 'PUT', body: value, key }));
  if (result) applySave(result);
}

function applySave(result: Settings) {
  apply({ ...current.value, ...result });
  saved.value = true;
}

async function retry() {
  const result = await update.retry() as Settings | undefined;
  if (result) applySave(result);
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
            <NumericDraft :before="current.weights[field]" decimal
              :id="`heat-${field}`" :value="weights[field]" @update:value="changeField(field, $event)"
              style="width: 100%" :minimum="0" :maximum="maximumWeight" :step="0.1" :disabled="busy"
            />
          </FormItem>
        </div>
        <FormItem v-if="current.window_days !== undefined" :label="t('heatWeights.windowDays')" html-for="heat-window-days">
          <NumericDraft :before="current.window_days"
            id="heat-window-days" :value="windowDays" aria-describedby="heat-window-days-help"
            style="width: 100%" :minimum="1" :maximum="maximumWindowDays"  :disabled="busy"
            @update:value="windowDays = typeof $event === 'number' ? $event : undefined"
          />
          <div id="heat-window-days-help" class="mt-1 text-sm text-muted-foreground">
            <p>{{ t('heatWeights.windowRange', { maximum: maximumWindowDays }) }}</p>
            <p v-if="current.verified_window_days === undefined">{{ t('heatWeights.windowUnverified') }}</p>
          </div>
        </FormItem>
        <p v-if="changed && !validWeights" role="status" class="mb-3 text-sm">{{ t('heatWeights.invalid') }}</p>
        <MutationAlert
          :busy="update.busy.value" :error="update.error.value" :uncertain="update.uncertain.value"
          :success="saved ? t('page.common.saved') : ''" @retry="retry"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="busy || !changed || !validWeights || !validWindow">{{ t('page.common.save') }}</Button>
          <Button v-if="update.error.value === 'conflict'" :disabled="busy" @click="reload">{{ t('heatWeights.reload') }}</Button>
        </div>
      </Form>
    </Card>
  </AdminPage>
</template>
