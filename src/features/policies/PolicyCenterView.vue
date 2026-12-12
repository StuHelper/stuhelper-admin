<script setup lang="ts">
import type {
  PolicyDescriptor,
  PolicyEntry,
} from './api';

import { queryKeys } from '@stuhelper/sdk/query-keys';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Card,
  Input,
  Select,
  TabPane,
  Tabs,
  Tag,
} from 'ant-design-vue';
import { History, Save } from 'lucide-vue-next';

import { usePolicyDrafts } from './usePolicyDrafts';
import PolicyHistoryDrawer from './PolicyHistoryDrawer.vue';
import PolicySaveModal from './PolicySaveModal.vue';
import PolicyValueInput from './PolicyValueInput.vue';
import LifecyclePolicyCard from '#/features/media/LifecyclePolicyCard.vue';
import { ApiError, errorCode } from '#/shared/api/errors';
import { useScopedQuery } from '#/shared/composables/async';
import { RouterLink } from 'vue-router';
import { pageTitles, runtimeSettings } from '#/navigation';
import { useNavigation } from '#/shared/navigation';
import { routeCapabilityAvailable, useCapabilities } from '#/shared/capabilities';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { useSchoolScope } from '#/shared/school-scope';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import {
  formatPolicyValue,
  usePolicyCenterApi,
  validateAuditReason,
} from './api';

const { t, te } = useI18n();
const errorText = useErrorText();
const format = useFormat();
const capabilities = useCapabilities();
const session = useSession();
const queryClient = useQueryClient();
const { schoolId: urlSchoolId } = useSchoolScope();

const activeTab = useOptionalRouteQuery('tab', 'policies', 'replace');
const moduleFilter = useOptionalRouteQuery('module', '', 'replace');
const searchFilter = useOptionalRouteQuery('q', '', 'replace');
const scopeMode = ref<'global' | 'school'>(urlSchoolId.value ? 'school' : 'global');

watch(
  urlSchoolId,
  (id) => {
    scopeMode.value = id ? 'school' : 'global';
  },
  { immediate: true },
);

const effectiveSchoolId = computed(() =>
  scopeMode.value === 'school' && urlSchoolId.value ? urlSchoolId.value : undefined,
);
const api = usePolicyCenterApi(() => effectiveSchoolId.value);
const actorId = computed(() => session.session.value?.profile.id ?? 'guest');

const policyScope = computed(() => ({
  principalId: actorId.value,
  schoolId: effectiveSchoolId.value,
}));
let policyScopeGen = 0;

const schemaQuery = useScopedQuery<PolicyDescriptor[]>(
  () => queryKeys.policies.schema(policyScope.value),
  (signal) => api.listSchema(effectiveSchoolId.value, signal),
  {
    immediate: true,
    keepData: true,
    staleTime: 15_000,
    enabled: computed(() => session.state.value === 'member'),
  },
);

const policiesQuery = useScopedQuery<PolicyEntry[]>(
  () => queryKeys.policies.list(policyScope.value),
  (signal) => api.listPolicies(effectiveSchoolId.value, signal),
  {
    immediate: true,
    keepData: true,
    staleTime: 15_000,
    enabled: computed(() => session.state.value === 'member'),
  },
);

const policyByKey = computed(() => {
  const map = new Map<string, PolicyEntry>();
  for (const item of policiesQuery.data.value ?? []) {
    map.set(item.key, item);
  }
  return map;
});

const globalPoliciesQuery = useScopedQuery<PolicyEntry[]>(
  () => queryKeys.policies.list({ principalId: actorId.value, schoolId: undefined }),
  (signal) => api.listPolicies(undefined, signal),
  {
    immediate: true,
    keepData: true,
    staleTime: 15_000,
    enabled: computed(() => session.state.value === 'member' && scopeMode.value === 'school'),
  },
);

const globalPolicyByKey = computed(() => {
  const map = new Map<string, PolicyEntry>();
  for (const item of globalPoliciesQuery.data.value ?? []) {
    map.set(item.key, item);
  }
  return map;
});

const { drafts, boundsError, isDirty, hasAnyDirtyDraft, syncDrafts, resetDraftState } =
  usePolicyDrafts(schemaQuery.data, policiesQuery.data, currentValue);

function humanizeKey(key: string): string {
  return key
    .replace(/^policy\./, '')
    .replace(/\.(?:title|description)$/, '')
    .split(/[._]+/)
    .filter(Boolean)
    .join(' ');
}

function resolvePolicyText(key: string, fallback: string): string {
  const namespaced = `policyCenter.descriptors.${key}`;
  if (te(namespaced)) return t(namespaced);
  if (te(key)) return t(key);
  return fallback;
}

function descriptorTitle(desc: PolicyDescriptor): string {
  return resolvePolicyText(desc.title_key, humanizeKey(desc.key));
}

function descriptorDescription(desc: PolicyDescriptor): string {
  return resolvePolicyText(desc.description_key, desc.key);
}

const navigation = useNavigation();
const specialistSettings = [
  ...runtimeSettings,
  ...[
    '/verification', '/catalog/timetable', '/catalog/teacher-sites', '/moderation/presentation',
    '/moderation/policies', '/resources/categories', '/resources/directories', '/billing/config',
    '/billing/memberships', '/storage/custody', '/storage/contributions', '/storage/admissions',
    '/system/sessions', '/system/eligibility', '/system/operations', '/system/access-guard',
    '/system/legal/documents', '/system/legal/variables', '/qq/groups',
  ].map(path => ({ path, title: pageTitles[path]! })),
];
const destinations = computed(() => {
  const term = searchFilter.value.trim().toLowerCase();
  const module = moduleFilter.value.trim();
  return specialistSettings.filter(({ path, title }) => {
    if (!navigation.canShow(path) || !routeCapabilityAvailable(path, capabilities.has)) return false;
    const keys = [path, title, t(title)].join(' ').toLowerCase();
    return (!module || keys.includes(module)) && (!term || keys.includes(term));
  });
});

const modules = computed(() => {
  const set = new Set<string>();
  for (const desc of schemaQuery.data.value ?? []) set.add(desc.module);
  return [...set].sort();
});

const filteredDescriptors = computed(() => {
  const mod = moduleFilter.value.trim();
  const q = searchFilter.value.trim().toLowerCase();
  return (schemaQuery.data.value ?? []).filter((desc) => {
    if (mod && desc.module !== mod) return false;
    if (!q) return true;
    const title = descriptorTitle(desc);
    const detail = descriptorDescription(desc);
    return (
      desc.key.toLowerCase().includes(q) ||
      desc.module.toLowerCase().includes(q) ||
      title.toLowerCase().includes(q) ||
      detail.toLowerCase().includes(q)
    );
  });
});

function currentValue(desc: PolicyDescriptor): unknown {
  return policyByKey.value.get(desc.key)?.value ?? desc.default;
}

function globalValue(desc: PolicyDescriptor): unknown {
  return globalPolicyByKey.value.get(desc.key)?.value ?? desc.default;
}

function currentRevision(desc: PolicyDescriptor): number {
  return policyByKey.value.get(desc.key)?.revision ?? 0;
}

function currentSource(desc: PolicyDescriptor): PolicyEntry['source'] {
  return policyByKey.value.get(desc.key)?.source ?? 'default';
}

// Diff confirmation modal state
const saveTarget = ref<PolicyDescriptor | null>(null);
const saveReason = ref('');
const saveBusy = ref(false);
const saveError = ref('');
const saveConflict = ref(false);
const saveSuccess = ref('');
let pendingSave: { fingerprint: string; key: string } | undefined;

function openSaveModal(desc: PolicyDescriptor) {
  if (boundsError(desc)) return;
  saveTarget.value = desc;
  saveReason.value = '';
  saveError.value = '';
  saveConflict.value = false;
}

async function confirmSave() {
  const desc = saveTarget.value;
  if (!desc || saveConflict.value || saveBusy.value) return;
  saveError.value = '';
  const validationErr = boundsError(desc);
  if (validationErr) {
    saveError.value = validationErr;
    return;
  }
  if (!validateAuditReason(saveReason.value)) {
    saveError.value = t('policyCenter.errors.reasonRequired');
    return;
  }
  const originScope = { ...policyScope.value };
  const originGen = policyScopeGen;
  const school = desc.scope === 'school_overridable' ? effectiveSchoolId.value : undefined;
  const body = {
    expected_revision: currentRevision(desc),
    value: drafts[desc.key],
    reason: saveReason.value.trim(),
  };
  const fingerprint = JSON.stringify([originScope, desc.key, school, body]);
  if (pendingSave?.fingerprint !== fingerprint) pendingSave = { fingerprint, key: crypto.randomUUID() };
  saveBusy.value = true;
  try {
    const updated = await api.updatePolicy(desc.key, body, pendingSave.key, school);
    if (policyScopeGen === originGen) pendingSave = undefined;
    await queryClient.invalidateQueries({ queryKey: queryKeys.policies.all(originScope) });
    if (policyScopeGen !== originGen) return;
    saveTarget.value = null;
    saveSuccess.value = t('policyCenter.saved', {
      key: updated.key,
      revision: format.value.number(updated.revision),
    });
    await Promise.all([schemaQuery.reload(), policiesQuery.reload()]);
    if (policyScopeGen !== originGen) return;
    syncDrafts(new Set([desc.key]));
  } catch (error) {
    if (policyScopeGen !== originGen) return;
    if (error instanceof ApiError && error.code === 'cancelled') {
      return;
    }
    if (error instanceof ApiError && error.status === 409) {
      saveConflict.value = true;
      saveError.value = t('policyCenter.errors.conflict');
    } else if (error instanceof ApiError && error.status === 400) {
      saveError.value = t('policyCenter.errors.invalidInput');
    } else {
      saveError.value = errorText(errorCode(error));
    }
  } finally {
    if (policyScopeGen === originGen) {
      saveBusy.value = false;
    }
  }
}

async function reloadAfterConflict() {
  const origin = policyScopeGen;
  saveBusy.value = true;
  try {
    await Promise.all([
      schemaQuery.reload(),
      policiesQuery.reload(),
    ]);
    if (origin !== policyScopeGen) return;
    if (schemaQuery.status.value === 'error' || policiesQuery.status.value === 'error') {
      saveError.value = errorText(schemaQuery.error.value || policiesQuery.error.value);
      return;
    }
    // Keep the administrator's unsaved draft intact so they can compare against the new server value.
    syncDrafts();
    saveConflict.value = false;
    saveError.value = '';
  } finally {
    if (origin === policyScopeGen) saveBusy.value = false;
  }
}

const lifecycleState = ref<'clean' | 'uncertain' | 'unsaved'>('clean');
const lifecycleError = ref('');
function denyLifecycle(cause: ApiError) {
  lifecycleState.value = 'clean';
  lifecycleError.value = errorText(cause.code);
}

const historyTarget = ref<PolicyDescriptor | null>(null);
const rollbackBusy = ref(false);

watch(
  policyScope,
  () => {
    policyScopeGen++;
    resetDraftState();
    lifecycleState.value = 'clean';
    lifecycleError.value = '';
    saveSuccess.value = '';
    pendingSave = undefined;
    historyTarget.value = null;
    saveReason.value = '';
    saveTarget.value = null;
    saveBusy.value = false;
    saveError.value = '';
    saveConflict.value = false;
    rollbackBusy.value = false;
  },
  { flush: 'sync' },
);

async function afterRollback(key: string, message: string) {
  const origin = policyScopeGen;
  saveSuccess.value = message;
  await Promise.all([schemaQuery.reload(), policiesQuery.reload()]);
  if (origin === policyScopeGen) syncDrafts(new Set([key]));
}

function leaveMessage() {
  if (lifecycleState.value === 'uncertain') return t('page.common.leaveUncertain');
  return saveBusy.value || rollbackBusy.value || hasAnyDirtyDraft.value || lifecycleState.value === 'unsaved'
    ? t('page.common.leaveUnsaved')
    : '';
}
useLeaveGuard(leaveMessage, { guardSchool: true });

function selectScope(next: 'global' | 'school') {
  if (scopeMode.value === next) return;
  const question = leaveMessage();
  if (!question || window.confirm(question)) scopeMode.value = next;
}

const loadStatus = computed(() => {
  if (session.state.value === 'loading') return 'loading';
  if (session.state.value !== 'member') return 'error';
  if (
    (schemaQuery.status.value === 'loading' && !schemaQuery.data.value) ||
    (policiesQuery.status.value === 'loading' && !policiesQuery.data.value)
  ) {
    return 'loading';
  }
  if (schemaQuery.status.value === 'error' || policiesQuery.status.value === 'error') return 'error';
  return 'ready';
});
const loadError = computed(() => {
  if (session.state.value === 'guest') return 'unauthenticated';
  if (session.state.value === 'error') return 'unavailable';
  return schemaQuery.error.value || policiesQuery.error.value;
});

function retryLoad() {
  if (session.state.value !== 'member') {
    void session.reload();
  } else {
    void schemaQuery.reload();
    void policiesQuery.reload();
  }
}

</script>

<template>
  <AdminPage
    :title="t('policyCenter.title')"
    :description="t('policyCenter.description')"
  >
    <template #extra>
      <div v-if="urlSchoolId" class="flex items-center gap-1.5">
        <Button
          size="small"
          :type="scopeMode === 'global' ? 'primary' : 'default'"
          @click="selectScope('global')"
        >
          {{ t('policyCenter.scope.global') }}
        </Button>
        <Button
          size="small"
          :type="scopeMode === 'school' ? 'primary' : 'default'"
          @click="selectScope('school')"
        >
          {{ t('policyCenter.scope.school', { school: urlSchoolId }) }}
        </Button>
      </div>
    </template>

    <Tabs
      :active-key="activeTab || 'policies'"
      @change="activeTab = String($event)"
    >
      <TabPane key="policies" :tab="t('policyCenter.tabs.policies')">
        <div class="flex flex-col gap-3">
          <Alert
            v-if="saveSuccess"
            type="success"
            show-icon
            closable
            :message="saveSuccess"
            data-testid="policy-save-success"
            @close="saveSuccess = ''"
          />

          <LoadState
            v-if="loadStatus !== 'ready'"
            :status="loadStatus"
            :error="loadError"
            @retry="retryLoad"
          />

          <template v-else>
            <div class="flex flex-wrap items-center gap-2">
              <Input
                v-model:value="searchFilter"
                :placeholder="t('policyCenter.searchPlaceholder')"
                allow-clear
                class="sm:w-72"
              />
              <Select
                :value="moduleFilter || undefined"
                allow-clear
                :placeholder="t('policyCenter.moduleFilter')"
                class="w-48"
                :options="modules.map((m) => ({ label: m, value: m }))"
                @change="moduleFilter = typeof $event === 'string' ? $event : ''"
              />
            </div>

            <nav v-if="destinations.length" data-testid="policy-settings-links" :aria-label="t('navigation.operations')" class="flex flex-wrap gap-x-4 gap-y-2">
              <RouterLink
                v-for="item in destinations"
                :key="item.path"
                :to="{ path: item.path, query: effectiveSchoolId ? { school: effectiveSchoolId } : {} }"
                class="text-primary hover:underline"
              >
                {{ t(item.title) }}
              </RouterLink>
            </nav>

            <div class="grid gap-3">
              <Card
                v-for="desc in filteredDescriptors"
                :key="desc.key"
                :bordered="false"
                :data-testid="`policy-card-${desc.key}`"
              >
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <div class="min-w-0 flex-1 basis-72 [overflow-wrap:anywhere]">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium text-foreground">
                        {{ descriptorTitle(desc) }}
                      </span>
                      <Tag>{{ desc.module }}</Tag>
                      <Tag :color="currentSource(desc) === 'school' ? 'purple' : currentSource(desc) === 'global' ? 'blue' : 'default'">
                        {{ t(`policyCenter.source.${currentSource(desc)}`) }}
                      </Tag>
                      <Tag v-if="scopeMode === 'school' && desc.scope === 'school_overridable'" color="blue">
                        {{ `${t('policyCenter.scope.global')}: ${formatPolicyValue(globalValue(desc), desc.value_type)}` }}
                      </Tag>
                      <span class="text-xs text-muted-foreground">
                        {{ desc.key }} · r{{ format.number(currentRevision(desc)) }}
                      </span>
                    </div>
                    <p class="mb-2 mt-1 text-xs text-muted-foreground">
                      {{ descriptorDescription(desc) }}
                    </p>

                    <PolicyValueInput
                      v-model="drafts[desc.key]"
                      :current="currentValue(desc)"
                      :desc="desc"
                      :error="boundsError(desc)"
                    />
                  </div>

                  <div class="flex max-w-full flex-wrap items-center gap-2">
                    <Button
                      size="small"
                      class="!inline-flex !h-auto min-h-6 max-w-full items-center gap-1 !whitespace-normal"
                      :data-testid="`policy-history-${desc.key}`"
                      @click="historyTarget = desc"
                    >
                      <History class="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{{ t('policyCenter.actions.history') }}</span>
                    </Button>
                    <Button
                      type="primary"
                      size="small"
                      class="!inline-flex !h-auto min-h-6 max-w-full items-center gap-1 !whitespace-normal"
                      :disabled="!isDirty(desc) || Boolean(boundsError(desc))"
                      :data-testid="`policy-save-${desc.key}`"
                      @click="openSaveModal(desc)"
                    >
                      <Save class="size-3.5 shrink-0" aria-hidden="true" />
                      <span>{{ t('page.common.save') }}</span>
                    </Button>
                  </div>
                </div>
              </Card>
            </div>
          </template>
        </div>
      </TabPane>

      <TabPane
        v-if="capabilities.has('media.policy.manage')"
        key="media-lifecycle"
        :tab="t('mediaLifecycle.title')"
      >
        <Alert v-if="lifecycleError" type="error" role="alert" :message="lifecycleError" />
        <LifecyclePolicyCard
          v-else
          :key="JSON.stringify(policyScope)"
          @denied="denyLifecycle"
          @edit-state="lifecycleState = $event"
        />
      </TabPane>
    </Tabs>

    <PolicySaveModal
      v-model:reason="saveReason"
      :target="saveTarget"
      :before="saveTarget && currentValue(saveTarget)"
      :after="saveTarget && drafts[saveTarget.key]"
      :busy="saveBusy"
      :conflict="saveConflict"
      :error="saveError"
      @reload="reloadAfterConflict"
      @cancel="saveTarget = null"
      @confirm="confirmSave"
    />

    <PolicyHistoryDrawer
      v-model="historyTarget"
      v-model:busy="rollbackBusy"
      :scope="policyScope"
      :revision="historyTarget ? currentRevision(historyTarget) : 0"
      :current="historyTarget ? currentValue(historyTarget) : undefined"
      @saved="afterRollback"
    />
  </AdminPage>
</template>
