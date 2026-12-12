<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { components } from '@stuhelper/sdk/generated/reviews';

import { computed, onMounted, ref, useId } from 'vue';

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
const _instanceId = useId();

type Settings = components['schemas']['RecommendationPolicySettings'];
type Field = Exclude<keyof Settings, 'revision'>;

const { t } = useI18n();
const http = useHttp();
const parse = parseSchema<Settings>(reviewsSchemas, 'RecommendationPolicySettings');
const path = '/api/v1/reviews/admin/recommendation-policy';
const loaded = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "RecommendationSettings", "loaded", _instanceId], (signal) => http.json(path, parse, { signal }));
const current = ref<Settings>();
const fields = [
  { name: 'minimum_samples', minimum: 1, maximum: 1000, step: 1 },
  { name: 'average_at', minimum: 1, maximum: 5, step: 0.1 },
  { name: 'recommended_at', minimum: 1, maximum: 5, step: 0.1 },
  { name: 'strongly_recommended_at', minimum: 1, maximum: 5, step: 0.1 },
] as const;
const values = ref<Record<Field, number | undefined>>({
  minimum_samples: undefined,
  average_at: undefined,
  recommended_at: undefined,
  strongly_recommended_at: undefined,
});
const saved = ref(false);
const update = useMutation({
  onDenied: () => {
    current.value = undefined;
    void load();
  },
});
const busy = computed(() => update.busy.value || update.uncertain.value);
const changed = computed(() => !!current.value && fields.some(({ name }) => values.value[name] !== current.value?.[name]));
const valid = computed(() => {
  const { average_at: average, minimum_samples: samples, recommended_at: recommended, strongly_recommended_at: strong } = values.value;
  return samples !== undefined && Number.isInteger(samples) && samples >= 1 && samples <= 1000 &&
    average !== undefined && recommended !== undefined && strong !== undefined &&
    average >= 1 && average < recommended && recommended < strong && strong <= 5;
});
useLeaveGuard(() => update.uncertain.value ? t('page.common.leaveUncertain') : (changed.value || update.busy.value ? t('page.common.leaveUnsaved') : ''));

function changeField(name: Field, value: null | number | string) {
  values.value[name] = typeof value === 'number' ? value : undefined;
}

function apply(value: Settings) {
  current.value = value;
  for (const { name } of fields) values.value[name] = value[name];
}

async function load() {
  current.value = undefined;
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
  if (!current.value || !changed.value || !valid.value || busy.value) return;
  const { average_at, minimum_samples, recommended_at, strongly_recommended_at } = values.value;
  if (average_at === undefined || minimum_samples === undefined || recommended_at === undefined || strongly_recommended_at === undefined) return;
  const body: Settings = { revision: current.value.revision, average_at, minimum_samples, recommended_at, strongly_recommended_at };
  saved.value = false;
  const result = await update.run('recommendation-policy', body, (value, key) => http.json(path, parse, { method: 'PUT', body: value, key }));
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
  <AdminPage :title="t('recommendationSettings.title')" :description="t('recommendationSettings.intro')">
    <Card :bordered="false" class="max-w-2xl">
      <LoadState v-if="!current" :status="loaded.status.value" :error="loaded.error.value" @retry="reload" />
      <Form v-else layout="vertical" @submit.prevent="save">
        <div class="grid gap-x-4 sm:grid-cols-2">
          <FormItem
            v-for="field in fields" :key="field.name"
            :label="t(`recommendationSettings.${field.name}`)" :html-for="`recommendation-${field.name}`"
          >
            <NumericDraft :before="current[field.name]" :decimal="field.step !== 1"
              :id="`recommendation-${field.name}`" :value="values[field.name]" @update:value="changeField(field.name, $event)"
              class="w-full" :minimum="field.minimum" :maximum="field.maximum" :step="field.step" :disabled="busy"
            />
          </FormItem>
        </div>
        <p v-if="changed && !valid" role="status" class="mb-3 text-sm">{{ t('recommendationSettings.order') }}</p>
        <MutationAlert
          :busy="update.busy.value" :error="update.error.value" :uncertain="update.uncertain.value"
          :success="saved ? t('page.common.saved') : ''" @retry="retry"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="busy || !changed || !valid">{{ t('page.common.save') }}</Button>
          <Button v-if="update.error.value === 'conflict'" :disabled="busy" @click="reload">{{ t('recommendationSettings.reload') }}</Button>
        </div>
      </Form>
    </Card>
  </AdminPage>
</template>
