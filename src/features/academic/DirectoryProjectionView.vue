<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { DirectoryProjectionRebuild, DirectoryProjectionRun } from './directoryProjectionApi';

import { computed, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Form, FormItem, Input, Select } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { useCampusId } from './campus';
import CampusPending from './CampusPending.vue';
import DirectoryPolicySelect from './DirectoryPolicySelect.vue';
import { buildDirectoryPolicy, directoryPolicyDraft, useDirectoryProjection } from './directoryProjectionApi';

const { t } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const api = useDirectoryProjection();
const session = useSession();
const school = useCampusId();
const account = computed(() => session.session.value?.profile.id);
const draft = ref(directoryPolicyDraft());
const originalYear = ref(draft.value.cutoff_year);
const original = ref(JSON.stringify(draft.value));
const dirty = computed(() => JSON.stringify(draft.value) !== original.value);
const policy = computed(() => buildDirectoryPolicy(draft.value));
const receipt = ref<DirectoryProjectionRun>();
const listFields = ['excluded_course_names', 'excluded_category_names', 'hidden_category_names'] as const;
const seasons = ['spring', 'summer', 'autumn'] as const;

const status = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "DirectoryProjectionView", "status"], (signal) => api.read(school.value, signal), { onDenied: clearDraft });
const publication = shallowRef(newPublication());
const latest = computed(() => status.data.value?.latest_run ?? receipt.value);
const queued = computed(() => latest.value?.status === 'queued' || latest.value?.status === 'running');
const locked = computed(() => publication.value.busy.value || publication.value.uncertain.value || queued.value);

function newPublication() {
  const target = school.value;
  const actor = account.value;
  return useMutation({ onDenied: () => {
    if (school.value !== target || account.value !== actor) return;
    clearDraft();
    void status.reload();
  } });
}

function setDraft(value: ReturnType<typeof directoryPolicyDraft>) {
  draft.value = value;
  originalYear.value = value.cutoff_year;
  original.value = JSON.stringify(value);
}

function clearDraft() {
  receipt.value = undefined;
  setDraft(directoryPolicyDraft());
}

function reloadAfterDenial() {
  clearDraft();
  void status.reload();
}

watch([school, account], ([target, actor]) => {
  status.clear();
  publication.value = newPublication();
  clearDraft();
  if (target && actor) void status.reload();
}, { immediate: true, flush: 'sync' });

watch(status.data, (value) => {
  if (!value) return;
  receipt.value = undefined;
  const pending = value.latest_run?.status === 'queued' || value.latest_run?.status === 'running';
  const visible = pending ? value.latest_run?.policy ?? value.published?.policy : value.published?.policy;
  setDraft(directoryPolicyDraft(visible));
});

useLeaveGuard(() => {
  if (publication.value.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || publication.value.busy.value ? t('page.common.leaveUnsaved') : '';
});

async function refresh() {
  if (!dirty.value || await confirm(t('page.common.leaveUnsaved'))) void status.reload();
}

function changeSports(enabled: boolean) {
  draft.value.sports = enabled ? { category_name: '', course_names: [], projects: [] } : undefined;
}

function addProject() {
  draft.value.sports?.projects.push({ key: crypto.randomUUID(), name: '', source_codes: [] });
}

async function apply(retry = false) {
  const target = school.value;
  const actor = account.value;
  const mutation = publication.value;
  if (!target || !actor || mutation.busy.value || queued.value) return;
  if (retry !== mutation.uncertain.value || (!retry && (!policy.value || !dirty.value))) return;
  const result = retry
    ? await mutation.retry() as DirectoryProjectionRun | undefined
    : await mutation.run<DirectoryProjectionRebuild, DirectoryProjectionRun>(
        target, { policy: policy.value }, (body, key) => api.publish(target, body, key),
      );
  if (!result || school.value !== target || account.value !== actor) return;
  receipt.value = result;
  await status.reload();
}
</script>

<template>
  <AdminPage :title="t('directoryProjection.title')">
    <CampusPending v-if="!school" @ready="school = $event" />
    <div v-else class="flex max-w-5xl flex-col gap-3">
      <MutationAlert
        :busy="publication.busy.value"
        :error="publication.error.value"
        :uncertain="publication.uncertain.value"
        @retry="apply(true)"
      />
      <LoadState :status="status.status.value" :error="status.error.value" @retry="refresh">
        <template v-if="status.data.value">
          <Card :bordered="false" size="small">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <p v-if="status.data.value.published" class="m-0">
                {{ t('directoryProjection.publishedAt', { time: format.dateTime(status.data.value.published.built_at) }) }}
              </p>
              <p v-else class="m-0">{{ t('directoryProjection.notPublished') }}</p>
              <Button :disabled="publication.busy.value || publication.uncertain.value" @click="refresh">
                {{ t('directoryProjection.refresh') }}
              </Button>
            </div>
            <Alert
              v-if="latest"
              :type="latest.status === 'failed' || latest.status === 'timed_out' ? 'error' : 'info'"
              class="mt-3"
              :message="t(`directoryProjection.states.${latest.status}`)"
              role="status"
              show-icon
            />
          </Card>
          <Form :key="`${account}:${school}`" layout="vertical" @submit.prevent="apply()">
            <Card :title="t('directoryProjection.visibility')" :bordered="false" size="small">
              <div class="grid gap-x-4 sm:grid-cols-2">
                <FormItem :label="t('directoryProjection.cutoffYear')" html-for="directory-cutoff-year">
                  <NumericDraft :before="originalYear"
                    id="directory-cutoff-year"
                    :value="draft.cutoff_year ?? undefined"
                    :minimum="2023"
                    :maximum="2200"
                    :disabled="locked"
                    @update:value="(value) => draft.cutoff_year = typeof value === 'number' ? value : null"
                  />
                </FormItem>
                <FormItem :label="t('directoryProjection.cutoffSeason')" html-for="directory-cutoff-season">
                  <Select
                    id="directory-cutoff-season"
                    v-model:value="draft.cutoff_season"
                    :options="seasons.map((value) => ({ value, label: t(`directoryProjection.seasons.${value}`) }))"
                    :disabled="locked"
                  />
                </FormItem>
              </div>
              <FormItem v-for="field in listFields" :key="field" :label="t(`directoryProjection.${field}`)" :html-for="`directory-${field}`">
                <DirectoryPolicySelect
                  v-model:values="draft[field]"
                  :input-id="`directory-${field}`"
                  :label="t(`directoryProjection.${field}`)"
                  :kind="field === 'excluded_course_names' ? 'course' : 'category'"
                  :school="school"
                  :disabled="locked"
                  @denied="reloadAfterDenial"
                />
              </FormItem>
            </Card>
            <Card class="mt-3" :title="t('directoryProjection.aliases')" :bordered="false" size="small">
              <div v-for="(alias, index) in draft.category_aliases" :key="index" class="grid gap-x-3 sm:grid-cols-2">
                <FormItem :label="t('directoryProjection.aliasFrom')" :html-for="`directory-alias-from-${index}`">
                  <DirectoryPolicySelect
                    v-model:value="alias.from"
                    :input-id="`directory-alias-from-${index}`"
                    :label="t('directoryProjection.aliasFrom')"
                    kind="category"
                    :school="school"
                    :disabled="locked"
                    @denied="reloadAfterDenial"
                  />
                </FormItem>
                <FormItem :label="t('directoryProjection.aliasTo')" :html-for="`directory-alias-to-${index}`">
                  <DirectoryPolicySelect
                    v-model:value="alias.to"
                    :input-id="`directory-alias-to-${index}`"
                    :label="t('directoryProjection.aliasTo')"
                    kind="category"
                    :school="school"
                    :disabled="locked"
                    editable
                    @denied="reloadAfterDenial"
                  />
                </FormItem>
                <div class="mb-4 flex flex-wrap items-center gap-2 sm:col-span-2">
                  <Checkbox v-model:checked="alias.retire_source" :disabled="locked">{{ t('directoryProjection.retireSource') }}</Checkbox>
                  <Button size="small" :disabled="locked" @click="draft.category_aliases.splice(index, 1)">{{ t('directoryProjection.remove') }}</Button>
                </div>
              </div>
              <Button :disabled="locked || draft.category_aliases.length >= 256" @click="draft.category_aliases.push({ from: '', to: '' })">
                {{ t('directoryProjection.addAlias') }}
              </Button>
            </Card>
            <Card class="mt-3" :title="t('directoryProjection.sports')" :bordered="false" size="small">
              <Checkbox :checked="!!draft.sports" :disabled="locked" @update:checked="changeSports">
                {{ t('directoryProjection.groupSports') }}
              </Checkbox>
              <div v-if="draft.sports" class="mt-4">
                <FormItem :label="t('directoryProjection.sportsCategory')" html-for="directory-sports-category">
                  <DirectoryPolicySelect
                    v-model:value="draft.sports.category_name"
                    input-id="directory-sports-category"
                    :label="t('directoryProjection.sportsCategory')"
                    kind="category"
                    :school="school"
                    :disabled="locked"
                    editable
                    @denied="reloadAfterDenial"
                  />
                </FormItem>
                <FormItem :label="t('directoryProjection.sportsCourses')" html-for="directory-sports-courses">
                  <DirectoryPolicySelect
                    v-model:values="draft.sports.course_names"
                    input-id="directory-sports-courses"
                    :label="t('directoryProjection.sportsCourses')"
                    kind="course"
                    :school="school"
                    :disabled="locked"
                    @denied="reloadAfterDenial"
                  />
                </FormItem>
                <div v-for="(project, index) in draft.sports.projects" :key="project.key" class="grid gap-x-3 sm:grid-cols-2">
                  <FormItem :label="t('directoryProjection.sportsProject')" :html-for="`directory-project-${index}`">
                    <Input :id="`directory-project-${index}`" v-model:value="project.name" :maxlength="256" :disabled="locked" />
                  </FormItem>
                  <FormItem :label="t('directoryProjection.sportsCodes')" :html-for="`directory-codes-${index}`">
                    <DirectoryPolicySelect
                      v-model:values="project.source_codes"
                      :input-id="`directory-codes-${index}`"
                      :label="t('directoryProjection.sportsCodes')"
                      kind="class"
                      :school="school"
                      :disabled="locked"
                      @denied="reloadAfterDenial"
                    />
                  </FormItem>
                  <div class="mb-4 sm:col-span-2">
                    <Button size="small" :disabled="locked" @click="draft.sports.projects.splice(index, 1)">{{ t('directoryProjection.remove') }}</Button>
                  </div>
                </div>
                <Button :disabled="locked || draft.sports.projects.length >= 256" @click="addProject">
                  {{ t('directoryProjection.addProject') }}
                </Button>
              </div>
            </Card>
            <p v-if="dirty && !policy" class="my-3 text-sm text-destructive" role="alert">{{ t('directoryProjection.completeRules') }}</p>
            <Button class="mt-3" type="primary" html-type="submit" :loading="publication.busy.value" :disabled="locked || !dirty || !policy">
              {{ t('directoryProjection.publish') }}
            </Button>
          </Form>
        </template>
      </LoadState>
    </div>
  </AdminPage>
</template>
