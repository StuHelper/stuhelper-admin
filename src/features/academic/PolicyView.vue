<script setup lang="ts">
import type { Policy, PolicyPreviewInput } from './api';

import { computed, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Card,
  Form,
  FormItem,
  Input,
  Radio,
  RadioGroup,
  Select,
  Space,
  Textarea,
} from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useAcademicAdmin } from './api';
import { useCampusId } from './campus';
import CampusPending from './CampusPending.vue';

// Review mode and blocked terms per content kind for the served school.
const { t } = useI18n();
const api = useAcademicAdmin();
const errorText = useErrorText();
const save = useMutation();
const school = useCampusId();
const kinds = [
  'course',
  'mentor',
  'reply',
  'resource',
  'community_post',
  'community_comment',
  'boya_material',
] as const;
const kind = ref<PolicyPreviewInput['kind']>('course');
const mode = ref<Policy['mode']>('published');
const words = ref('');
const sampleTitle = ref('');
const sampleBody = ref('');
const baseline = ref('');
const comparing = ref(false);
const success = ref('');
const form = () => JSON.stringify([mode.value, words.value]);
const dirty = computed(
  () => baseline.value !== '' && baseline.value !== form(),
);
const locked = computed(() => save.busy.value || save.uncertain.value);
const manualReview = computed(() => kind.value === 'resource');
const effectiveMode = computed(() => manualReview.value ? 'pending' : mode.value);
const blockedTerms = computed(() => [...new Set(words.value.split('\n').map(word => word.trim()).filter(Boolean))]);
const policy = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "PolicyView", "policy"], (signal) =>
  api.policy({ school_id: school.value, kind: kind.value }, signal),
);
const preview = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "PolicyView", "preview"], (signal) => api.previewPolicy({
  school_id: school.value,
  kind: kind.value,
  title: sampleTitle.value,
  body: sampleBody.value,
  mode: effectiveMode.value,
  blocked_terms: blockedTerms.value,
}, signal));
watch([sampleTitle, sampleBody, words, school, kind], preview.clear);

async function load(compare = false) {
  await policy.reload();
  const value = policy.data.value;
  if (!value) return;
  if (compare) {
    baseline.value = JSON.stringify([
      value.effective.mode,
      value.effective.blocked_terms.join('\n'),
    ]);
    save.dismiss();
    comparing.value = true;
    return;
  }
  comparing.value = false;
  mode.value = value.effective.mode;
  words.value = value.effective.blocked_terms.join('\n');
  baseline.value = form();
  save.dismiss();
}
watch(
  [school, kind],
  () => {
    success.value = '';
    comparing.value = false;
    if (school.value) void load();
  },
  { immediate: true },
);
useLeaveGuard(() => (dirty.value || locked.value ? t(save.uncertain.value ? 'page.common.leaveUncertain' : 'page.common.leaveUnsaved') : ''));

const savedPolicySummary = computed(() => {
  const value = policy.data.value;
  if (!value) return '';
  const terms = value.effective.blocked_terms.join(', ');
  return `${t(`page.moderation.policyModes.${value.effective.mode}`)}${terms ? ` · ${terms}` : ''}`;
});

async function submit() {
  success.value = '';
  const body: Policy = {
    school_id: school.value,
    kind: kind.value,
    mode: effectiveMode.value,
    blocked_terms: blockedTerms.value,
    revision: policy.data.value?.configured?.revision ?? 0,
  };
  if (
    await save.run(`policy:${school.value}:${kind.value}`, body, (value, key) =>
      api.savePolicy(value, key),
    )
  )
    await saved();
}
async function retry() {
  if (await save.retry()) await saved();
}
async function saved() {
  baseline.value = form();
  comparing.value = false;
  success.value = t('page.common.saved');
  await load();
}
</script>

<template>
  <AdminPage
    :title="t('page.moderation.policyTitle')"
    :description="t('page.moderation.policyIntro')"
  >
    <div class="flex flex-col gap-4">
      <Card :bordered="false">
        <Form layout="inline" class="flex flex-wrap gap-y-3">
<FormItem :label="t('page.moderation.contentKind')" html-for="policyview-field-1">
            <Select
id="policyview-field-1"
              v-model:value="kind"
              class="w-36"
              :disabled="locked || dirty"
              :options="
                kinds.map((value) => ({
                  value,
                  label: t(`page.moderation.kind.${value}`),
                }))
              "
            />
          </FormItem>
        </Form>
      </Card>
      <CampusPending v-if="!school" @ready="school = $event" />
      <Card v-if="school" :bordered="false">
        <LoadState
          :status="policy.status.value"
          :error="policy.error.value"
          @retry="load()"
        >
          <Form
            v-if="policy.data.value"
            layout="vertical"
            class="max-w-2xl"
            @submit.prevent="submit"
          >
            <Alert
              v-if="comparing"
              class="mb-4"
              type="info"
              show-icon
              :message="t('page.common.compareNotice')"
              :description="savedPolicySummary"
            />
            <Alert
              class="mb-4"
              type="info"
              show-icon
              :message="
                t(`page.moderation.policySource.${policy.data.value.source}`)
              "
            />
            <FormItem v-if="manualReview" :label="t('page.moderation.policyMode')">
              {{ t('page.moderation.policyModes.pending') }}
            </FormItem>
            <FormItem v-else :label="t('page.moderation.policyMode')">
              <RadioGroup v-model:value="mode" :disabled="locked">
                <Radio
                  v-for="value in ['published', 'pending', 'review']"
                  :key="value"
                  :value="value"
                  class="block"
                  >
{{ t(`page.moderation.policyModes.${value}`) }}
</Radio>
              </RadioGroup>
            </FormItem>
            <section v-if="manualReview" class="my-4 grid gap-2 rounded border p-3">
              <FormItem :label="t('page.resources.title')" html-for="policy-sample-title">
                <Input id="policy-sample-title" v-model:value="sampleTitle" :maxlength="500" />
              </FormItem>
              <FormItem :label="t('page.resources.description')" html-for="policy-sample-body">
                <Textarea id="policy-sample-body" v-model:value="sampleBody" :maxlength="16000" :rows="2" />
              </FormItem>
              <Button
html-type="button" class="justify-self-start" :loading="preview.status.value === 'loading'"
                :disabled="locked || (!sampleTitle.trim() && !sampleBody.trim())" @click="preview.reload"
>
                {{ t('page.moderation.policyPreview') }}
              </Button>
              <Alert
v-if="preview.data.value" show-icon role="status"
                :type="preview.data.value.result === 'blocked' ? 'warning' : 'info'"
                :message="t(preview.data.value.result === 'blocked' ? 'page.moderation.policyPreviewBlocked' : `page.moderation.policyModes.${ preview.data.value.result}`)"
                :description="preview.data.value.matched_terms.join(' · ')"
/>
              <Alert v-else-if="preview.error.value" type="error" role="alert" :message="errorText(preview.error.value)" />
            </section>
            <FormItem
              :label="t('page.moderation.blockedTerms')"
              :extra="t('page.moderation.blockedTermsHint')"
             html-for="policyview-field-2"
>
              <Textarea
id="policyview-field-2"
                v-model:value="words"
                :rows="8"
                :maxlength="10000"
                :disabled="locked"
              />
            </FormItem>
            <MutationAlert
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
