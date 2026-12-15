<script setup lang="ts">
import type { Presentation } from './api';

import { computed, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Card,
  Form,
  FormItem,
  Input,
  Select,
  Space,
} from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { dimensions, useAcademicAdmin } from './api';
import { useCampusId } from './campus';
import CampusPending from './CampusPending.vue';
import ratingDefaults from './rating-defaults.json';

// Five-level rating wording per language. Without a saved
// configuration the built-in wording of each language is the starting point.
const { t, locale } = useI18n();
const api = useAcademicAdmin();
const save = useMutation();
const school = useCampusId();
const language = ref(locale.value);
const form = ref<Presentation>();
const current = shallowRef<Presentation>();
const baseline = ref('');
const success = ref('');
const dirty = computed(
  () => !!form.value && JSON.stringify(form.value) !== baseline.value,
);
const locked = computed(() => save.busy.value || save.uncertain.value);
const view = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "PresentationView", "view"], (signal) => api.presentation(school.value, signal));

function buildPresentation(value: NonNullable<typeof view.data.value>): Presentation {
  return {
    ...value.effective,
    school_id: school.value,
    revision: value.configured?.revision ?? 0,
    rating_texts:
      Object.keys(value.effective.rating_texts).length > 0
        ? structuredClone(value.effective.rating_texts)
        : structuredClone(ratingDefaults),
  };
}

async function load(compare = false) {
  await view.reload();
  const value = view.data.value;
  if (!value) return;
  const serverPresentation = buildPresentation(value);
  if (compare && form.value) {
    // Keep the edits; adopt the current revision and show the saved values for comparison.
    form.value.revision = serverPresentation.revision;
    baseline.value = JSON.stringify(serverPresentation);
    current.value = serverPresentation;
    save.dismiss();
    return;
  }
  form.value = serverPresentation;
  baseline.value = JSON.stringify(form.value);
  current.value = undefined;
  save.dismiss();
}
watch(
  school,
  () => {
    success.value = '';
    if (school.value) void load();
  },
  { immediate: true },
);
useLeaveGuard(() => (dirty.value || locked.value ? t(save.uncertain.value ? 'page.common.leaveUncertain' : 'page.common.leaveUnsaved') : ''));

const currentSummary = computed(() => {
  if (!current.value) return '';
  const rows = current.value.rating_texts[language.value] ?? [];
  return rows.map((row) => row.join(' / ')).join(' · ');
});

async function submit() {
  if (!form.value) return;
  success.value = '';
  if (
    await save.run(`presentation:${school.value}`, form.value, (value, key) =>
      api.savePresentation(value, key),
    )
  )
    await saved();
}
async function retry() {
  if (await save.retry()) await saved();
}
async function saved() {
  success.value = t('page.common.saved');
  await load();
}
</script>

<template>
  <AdminPage
    :title="t('page.moderation.presentationTitle')"
    :description="t('page.moderation.presentationIntro')"
  >
    <div class="flex flex-col gap-4">
      <CampusPending v-if="!school" @ready="school = $event" />
      <Card v-if="school" :bordered="false">
        <LoadState
          :status="view.status.value"
          :error="view.error.value"
          @retry="load()"
        >
          <Form v-if="form" layout="vertical" @submit.prevent="submit">
            <Alert
              v-if="current"
              class="mb-4"
              type="info"
              show-icon
              :message="t('page.common.compareNotice')"
              :description="currentSummary"
            />
            <FormItem :label="t('page.moderation.ratingLanguage')" html-for="presentationview-field-1">
              <Select
id="presentationview-field-1"
                v-model:value="language"
                class="w-48"
                :options="
                  Object.keys(ratingDefaults).map((value) => ({
                    value,
                    label: value,
                  }))
                "
              />
            </FormItem>
            <div class="grid gap-4 lg:grid-cols-2">
              <fieldset
                v-for="(row, index) in form.rating_texts[language]"
                :key="`${language}-${index}`"
                class="rounded border p-3"
              >
                <legend class="px-1 font-semibold">
                  {{ t(`page.moderation.ratings.${dimensions[index]}.label`) }}
                </legend>
                <FormItem
                  v-for="(_, level) in row"
                  :key="level"
                  :label="
                    level === 0
                      ? t('page.moderation.dimensionName')
                      : t('page.moderation.levelLabel', { level })
                  "
                  class="mb-2"
                  :html-for="`presentation-${language}-${index}-${level}`"
>
                  <Input
                    :id="`presentation-${language}-${index}-${level}`"
                    v-model:value="row[level]"
                    :maxlength="100"
                    :disabled="locked"
                    :lang="language"
                  />
                </FormItem>
              </fieldset>
            </div>
            <MutationAlert
              class="mt-4"
              :busy="save.busy.value"
              :error="save.error.value"
              :uncertain="save.uncertain.value"
              :success="success"
              @retry="retry"
            />
            <Space class="mt-4" wrap>
              <Button
                type="primary"
                html-type="submit"
                :loading="save.busy.value"
                :disabled="save.uncertain.value || !dirty"
                >
{{ t('page.common.save') }}
</Button>
              <Button
                v-if="save.error.value === 'conflict'"
                :disabled="locked"
                @click="load(true)"
                >
{{ t('page.common.reloadCompare') }}
</Button>
              <Button :disabled="locked || !dirty" @click="load()">
{{
                t('page.common.discard')
              }}
</Button>
            </Space>
          </Form>
        </LoadState>
      </Card>
    </div>
  </AdminPage>
</template>
