<script setup lang="ts">
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { AuthorizedBotGroup, QuerySettings, QuerySettingsUpdate } from './api';

import { computed, onMounted, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Form, FormItem, Input, Select } from 'ant-design-vue';

import { useScopedQuery, useMutation } from '#/shared/composables/async';
import { fetchSchoolOptions } from '#/shared/school-scope';
import { useHttp } from '#/shared/session';
import { useLeaveGuard } from '#/shared/composables/leave';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import { settingsRetention, useInformationQuery } from './api';

type AuthorizationMode = 'individual' | 'group';

interface GroupDraft {
  id: number;
  authorization_mode: AuthorizationMode;
  platform: 'official' | 'onebot';
  group_id: string;
  school: string;
  label: string;
}

const officialGroupPattern = /^[A-Za-z0-9_-]{1,128}$/;
const onebotGroupPattern = /^[1-9][0-9]{4,19}$/;
const schoolPattern = /^(\*|[A-Za-z0-9._-]{1,128})$/;

const { t } = useI18n();
const api = useInformationQuery();
const loaded = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "information-query", "SettingsView", "loaded"], api.settings.bind(api));
const http = useHttp();
const schools = useScopedQuery(
  s => [s.principalId ?? 'anon', s.schoolId ?? 'global', 'information-query', 'group-schools'],
  signal => fetchSchoolOptions(http, signal),
);
const current = ref<QuerySettings>();
const bot = ref(false);
const retention = ref<number>();
const pause = ref(false);
const authorizedGroups = ref<GroupDraft[]>([]);
const saved = ref(false);
let nextDraftId = 1;

const update = useMutation({ onDenied: () => {
  current.value = undefined;
  authorizedGroups.value = [];
  void loaded.reload();
} });
const busy = computed(() => update.busy.value || update.uncertain.value);

const platformOptions = computed(() => [
  { value: 'official', label: t('informationQuerySettings.platformOfficial') },
  { value: 'onebot', label: t('informationQuerySettings.platformOnebot') },
]);

const hasGroupAuthorizationMode = computed(() => authorizedGroups.value.some(entry => entry.authorization_mode === 'group'));

function normalizeGroup(entry: { authorization_mode?: AuthorizationMode; platform: 'official' | 'onebot'; group_id: string; school: string; label?: string }): AuthorizedBotGroup {
  const group_id = entry.platform === 'official' ? entry.group_id.trim().toUpperCase() : entry.group_id.trim();
  const school = entry.school.trim();
  const label = (entry.label ?? '').trim();
  const authorization_mode: AuthorizationMode = entry.authorization_mode === 'group' ? 'group' : 'individual';
  return { authorization_mode, platform: entry.platform, group_id, school, ...(label ? { label } : {}) };
}

function canonicalGroups(entries: Array<{ authorization_mode?: AuthorizationMode; platform: 'official' | 'onebot'; group_id: string; school: string; label?: string }>): AuthorizedBotGroup[] {
  return entries.map(normalizeGroup).sort((a, b) => a.platform.localeCompare(b.platform) || a.group_id.localeCompare(b.group_id));
}

function isGroupValid(entry: GroupDraft): boolean {
  const gid = entry.platform === 'official' ? entry.group_id.trim().toUpperCase() : entry.group_id.trim();
  const school = entry.school.trim();
  const label = entry.label.trim();
  const validMode = entry.authorization_mode === 'individual' || entry.authorization_mode === 'group';
  const validId = entry.platform === 'official' ? officialGroupPattern.test(gid) : onebotGroupPattern.test(gid);
  return validMode && validId && schoolPattern.test(school) && [...label].length <= 100 && !/\p{Cc}/u.test(label);
}

const validGroups = computed(() => {
  if (authorizedGroups.value.length > 100) return false;
  const seen = new Set<string>();
  for (const entry of authorizedGroups.value) {
    if (!isGroupValid(entry)) return false;
    const norm = normalizeGroup(entry);
    const key = `${norm.platform}:${norm.group_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
});

const changed = computed(() => {
  if (current.value === undefined) return false;
  if (bot.value !== current.value.bot_enabled || retention.value !== current.value.retention_months || pause.value !== current.value.prune_paused) {
    return true;
  }
  return JSON.stringify(canonicalGroups(authorizedGroups.value)) !== JSON.stringify(canonicalGroups(current.value.authorized_groups ?? []));
});

useLeaveGuard(() => update.uncertain.value ? t('page.common.leaveUncertain') : (changed.value || update.busy.value ? t('page.common.leaveUnsaved') : ''));

function apply(value: QuerySettings) {
  current.value = value;
  bot.value = value.bot_enabled;
  retention.value = value.retention_months;
  pause.value = value.prune_paused;
  authorizedGroups.value = (value.authorized_groups ?? []).map(group => ({
    id: nextDraftId++,
    authorization_mode: group.authorization_mode === 'group' ? 'group' : 'individual',
    platform: group.platform,
    group_id: group.group_id,
    school: group.school,
    label: group.label ?? '',
  }));
}

function addAuthorizedGroup() {
  if (authorizedGroups.value.length >= 100 || busy.value) return;
  if (!schools.data.value && !schools.isFetching.value) void schools.reload();
  authorizedGroups.value.push({
    id: nextDraftId++,
    authorization_mode: 'individual',
    platform: 'official',
    group_id: '',
    school: '',
    label: '',
  });
}

function removeAuthorizedGroup(id: number) {
  if (busy.value) return;
  authorizedGroups.value = authorizedGroups.value.filter(item => item.id !== id);
}

watch(loaded.data, value => {
  if (value) {
    apply(value);
    if (value.authorized_groups.length) void schools.reload();
  } else {
    current.value = undefined;
    authorizedGroups.value = [];
    saved.value = false;
  }
}, { flush: 'sync' });
function reload() {
  current.value = undefined;
  saved.value = false;
  update.dismiss();
  void loaded.reload();
}
onMounted(reload);
const validRetention = computed(() => Number.isInteger(retention.value) && retention.value! >= settingsRetention.minimum && retention.value! <= settingsRetention.maximum);
async function save() {
  const revision = current.value?.revision;
  if (!revision || retention.value === undefined || !validRetention.value || !validGroups.value || !changed.value || busy.value) return;
  saved.value = false;
  const body: QuerySettingsUpdate = {
    expected_revision: revision,
    bot_enabled: bot.value,
    retention_months: retention.value,
    prune_paused: pause.value,
    authorized_groups: canonicalGroups(authorizedGroups.value),
  };
  const result = await update.run('information-query-settings', body, (value, key) => api.updateSettings(value, key));
  if (result) {
    apply(result);
    saved.value = true;
  }
}
async function retry() {
  const result = await update.retry() as QuerySettings | undefined;
  if (result) {
    apply(result);
    saved.value = true;
  }
}
</script>

<template>
  <AdminPage :title="t('informationQuerySettings.title')">
    <Card :bordered="false" class="max-w-5xl">
      <LoadState v-if="!current" :status="loaded.status.value" :error="loaded.error.value" @retry="reload" />
      <Form v-else layout="vertical" @submit.prevent="save">
        <FormItem :extra="current.bot_configured ? undefined : t('informationQuerySettings.botUnavailable')">
          <Checkbox v-model:checked="bot" :disabled="busy || !current.bot_configured">{{ t('informationQuerySettings.bot') }}</Checkbox>
        </FormItem>

        <FormItem :label="t('informationQuerySettings.authorizedGroups')" :extra="t('informationQuerySettings.authorizedGroupsHint')">
          <div class="flex flex-col gap-3">
            <div v-if="authorizedGroups.length === 0" class="text-sm text-neutral-500">
              {{ t('informationQuerySettings.authorizedGroupsEmpty') }}
            </div>
            <div
              v-for="entry in authorizedGroups"
              :key="entry.id"
              class="grid gap-2 rounded border border-neutral-200 p-3 md:grid-cols-12"
            >
              <div class="md:col-span-2">
                <Select
                  v-model:value="entry.platform"
                  :aria-label="t('informationQuerySettings.groupPlatform')"
                  :options="platformOptions"
                  :disabled="busy"
                  class="w-full"
                />
              </div>
              <div class="md:col-span-2">
                <select
                  v-model="entry.authorization_mode"
                  :aria-label="t('informationQuerySettings.authorizationMode')"
                  :disabled="busy"
                  class="ant-input min-h-8 w-full"
                >
                  <option value="individual">{{ t('informationQuerySettings.modeIndividual') }}</option>
                  <option value="group">{{ t('informationQuerySettings.modeGroup') }}</option>
                </select>
              </div>
              <div class="md:col-span-3">
                <Input
                  v-model:value="entry.group_id"
                  :aria-label="t('informationQuerySettings.groupId')"
                  :placeholder="t('informationQuerySettings.groupIdPlaceholder')"
                  :disabled="busy"
                />
              </div>
              <div class="md:col-span-2">
                <select
                  v-model="entry.school"
                  :aria-label="t('informationQuerySettings.groupSchool')"
                  :disabled="busy"
                  class="ant-input min-h-8 w-full"
                >
                  <option value="" disabled>{{ t('informationQuerySettings.groupSchoolPlaceholder') }}</option>
                  <option value="*">{{ t('informationQuerySettings.allSchools') }}</option>
                  <option
                    v-if="entry.school && entry.school !== '*' && !schools.data.value?.some(item => item.id === entry.school)"
                    :value="entry.school"
                    disabled
                  >{{ entry.school }}</option>
                  <option v-for="school in schools.data.value" :key="school.id" :value="school.id">{{ school.name }}</option>
                </select>
              </div>
              <div class="md:col-span-2">
                <Input
                  v-model:value="entry.label"
                  :aria-label="t('informationQuerySettings.groupLabel')"
                  :placeholder="t('informationQuerySettings.groupLabelPlaceholder')"
                  :disabled="busy"
                />
              </div>
              <div class="flex items-center justify-end md:col-span-1">
                <Button danger type="text" :disabled="busy" @click="removeAuthorizedGroup(entry.id)">
                  {{ t('informationQuerySettings.removeGroup') }}
                </Button>
              </div>
            </div>
            <Alert
              v-if="hasGroupAuthorizationMode"
              type="warning"
              show-icon
              :message="t('informationQuerySettings.groupModeWarning')"
            />
            <div v-if="authorizedGroups.length && schools.error.value" role="alert">
              {{ t('page.errors.unavailable') }}
              <Button type="link" @click="schools.reload">{{ t('page.common.retry') }}</Button>
            </div>
            <div v-if="!validGroups" class="text-sm text-red-600">
              {{ t('informationQuerySettings.authorizedGroupsInvalid') }}
            </div>
            <div>
              <Button type="dashed" :disabled="busy || authorizedGroups.length >= 100" @click="addAuthorizedGroup">
                {{ t('informationQuerySettings.addGroup') }}
              </Button>
            </div>
          </div>
        </FormItem>

        <FormItem :label="t('informationQuerySettings.retention')" html-for="query-retention-months">
          <NumericDraft :before="current.retention_months" id="query-retention-months" v-model:value="retention" :minimum="settingsRetention.minimum" :maximum="settingsRetention.maximum" :disabled="busy" />
        </FormItem>
        <FormItem>
          <Checkbox v-model:checked="pause" :disabled="busy">{{ t('informationQuerySettings.pause') }}</Checkbox>
        </FormItem>
        <MutationAlert
          :busy="update.busy.value" :error="update.error.value" :uncertain="update.uncertain.value"
          :success="saved ? t('page.common.saved') : ''" @retry="retry"
        />
        <div class="mt-3 flex flex-wrap gap-2">
          <Button type="primary" html-type="submit" :disabled="busy || !changed || !validRetention || !validGroups">{{ t('page.common.save') }}</Button>
          <Button v-if="update.error.value === 'conflict'" :disabled="busy" @click="reload">{{ t('page.common.retry') }}</Button>
        </div>
      </Form>
    </Card>
  </AdminPage>
</template>
