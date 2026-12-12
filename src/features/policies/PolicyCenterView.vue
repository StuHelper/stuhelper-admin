<script setup lang="ts">
import type {
  ByteUnit,
  DurationUnit,
  PolicyDescriptor,
  PolicyEntry,
  PolicyRevision,
} from './api';

import { queryKeys } from '@stuhelper/sdk/query-keys';
import { useQueryClient } from '@tanstack/vue-query';
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Card,
  Drawer,
  Input,
  InputNumber,
  Modal,
  Select,
  Switch,
  Table,
  TabPane,
  Tabs,
  Tag,
} from 'ant-design-vue';
import { ArrowRight, History, RotateCcw, Save } from 'lucide-vue-next';

import LifecyclePolicyCard from '#/features/media/LifecyclePolicyCard.vue';
import { ApiError, errorCode } from '#/shared/api/errors';
import { useScopedInfiniteQuery, useScopedQuery } from '#/shared/composables/async';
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
  BYTE_FACTORS,
  DURATION_FACTORS,
  formatPolicyValue,
  pickByteUnit,
  pickDurationUnit,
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

const drafts = reactive<Record<string, unknown>>({});
const lastServerValues = reactive<Record<string, unknown>>({});
const durationUnits = reactive<Record<string, DurationUnit>>({});
const byteUnits = reactive<Record<string, ByteUnit>>({});
const arrayText = reactive<Record<string, string>>({});
const arrayErrors = reactive<Record<string, boolean>>({});

function resetDraftState() {
  for (const key of Object.keys(drafts)) delete drafts[key];
  for (const key of Object.keys(lastServerValues)) delete lastServerValues[key];
  for (const key of Object.keys(arrayText)) delete arrayText[key];
  for (const key of Object.keys(arrayErrors)) delete arrayErrors[key];
}

watch(effectiveSchoolId, () => {
  resetDraftState();
});

function syncDrafts(forceKeys?: ReadonlySet<string>) {
  for (const desc of schemaQuery.data.value ?? []) {
    const entry = policyByKey.value.get(desc.key);
    const val = entry ? entry.value : desc.default;
    const prevServer = lastServerValues[desc.key];
    const hasDraft = desc.key in drafts;
    const wasClean =
      !hasDraft ||
      forceKeys?.has(desc.key) ||
      (!arrayErrors[desc.key] && JSON.stringify(drafts[desc.key]) === JSON.stringify(prevServer));
    lastServerValues[desc.key] = val;
    if (wasClean) {
      drafts[desc.key] = val;
      arrayErrors[desc.key] = false;
      if (desc.value_type === 'int_array' && Array.isArray(val)) {
        arrayText[desc.key] = val.join(', ');
      }
    }
    if (desc.value_type === 'duration_seconds' && typeof val === 'number') {
      durationUnits[desc.key] ??= pickDurationUnit(val);
    }
    if (desc.value_type === 'bytes' && typeof val === 'number') {
      byteUnits[desc.key] ??= pickByteUnit(val);
    }
  }
}

watch([() => schemaQuery.data.value, () => policiesQuery.data.value], () => syncDrafts(), {
  immediate: true,
});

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

function isDirty(desc: PolicyDescriptor): boolean {
  return Boolean(arrayErrors[desc.key]) || JSON.stringify(drafts[desc.key]) !== JSON.stringify(currentValue(desc));
}

function scaledDuration(key: string): number {
  const raw = Number(drafts[key] ?? 0);
  const unit = durationUnits[key] ?? 's';
  return Number((raw / DURATION_FACTORS[unit]).toFixed(4));
}

function updateScaledDuration(key: string, value: number | string | null) {
  if (value === null || value === '') return;
  const num = Number(value);
  if (!Number.isFinite(num)) return;
  const unit = durationUnits[key] ?? 's';
  drafts[key] = Math.round(num * DURATION_FACTORS[unit]);
}

function scaledBytes(key: string): number {
  const raw = Number(drafts[key] ?? 0);
  const unit = byteUnits[key] ?? 'B';
  return Number((raw / BYTE_FACTORS[unit]).toFixed(4));
}

function updateScaledBytes(key: string, value: number | string | null) {
  if (value === null || value === '') return;
  const num = Number(value);
  if (!Number.isFinite(num)) return;
  const unit = byteUnits[key] ?? 'B';
  drafts[key] = Math.round(num * BYTE_FACTORS[unit]);
}

function updateIntArray(key: string, raw: string) {
  arrayText[key] = raw;
  const tokens = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const valid = tokens.every((token) => /^-?\d+$/.test(token) && Number.isSafeInteger(Number(token)));
  if (!valid) {
    arrayErrors[key] = true;
    return;
  }
  arrayErrors[key] = false;
  drafts[key] = tokens.map((token) => Number(token));
}

function boundsError(desc: PolicyDescriptor): string {
  if (desc.value_type === 'int_array' && arrayErrors[desc.key]) {
    return t('policyCenter.errors.invalidInteger');
  }
  const val = drafts[desc.key];
  if (
    desc.value_type === 'int' ||
    desc.value_type === 'duration_seconds' ||
    desc.value_type === 'bytes'
  ) {
    if (typeof val !== 'number' || !Number.isSafeInteger(val)) {
      return t('policyCenter.errors.invalidInteger');
    }
    if (typeof desc.min === 'number' && val < desc.min) {
      return t('policyCenter.errors.outOfBounds', {
        min: format.value.number(desc.min),
        max: typeof desc.max === 'number' ? format.value.number(desc.max) : '∞',
      });
    }
    if (typeof desc.max === 'number' && val > desc.max) {
      return t('policyCenter.errors.outOfBounds', {
        min: typeof desc.min === 'number' ? format.value.number(desc.min) : '-∞',
        max: format.value.number(desc.max),
      });
    }
  }
  return '';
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
      saveError.value =
        (typeof error.detail === 'object' &&
        error.detail !== null &&
        'detail' in error.detail &&
        typeof error.detail.detail === 'string'
          ? error.detail.detail
          : '') || t('policyCenter.errors.invalidInput');
    } else {
      saveError.value = errorCode(error);
    }
  } finally {
    if (policyScopeGen === originGen) {
      saveBusy.value = false;
    }
  }
}

async function reloadAfterConflict() {
  saveBusy.value = true;
  try {
    await Promise.all([
      schemaQuery.reload(),
      policiesQuery.reload(),
    ]);
    if (schemaQuery.status.value === 'error' || policiesQuery.status.value === 'error') {
      saveError.value = schemaQuery.error.value || policiesQuery.error.value;
      return;
    }
    // Keep the administrator's unsaved draft intact so they can compare against the new server value.
    syncDrafts();
    saveConflict.value = false;
    saveError.value = '';
  } finally {
    saveBusy.value = false;
  }
}

// Revision history & rollback drawer (keyed infinite query prevents out-of-order response overwrite)
const historyTarget = ref<PolicyDescriptor | null>(null);
const rollbackReason = ref('');
const rollbackBusy = ref(false);
const rollbackError = ref('');

watch(
  policyScope,
  () => {
    policyScopeGen++;
    pendingSave = undefined;
    historyTarget.value = null;
    rollbackReason.value = '';
    saveReason.value = '';
    saveTarget.value = null;
    saveBusy.value = false;
    saveError.value = '';
    saveConflict.value = false;
    rollbackBusy.value = false;
    rollbackError.value = '';
  },
  { flush: 'sync' },
);

const historyScopeId = computed(() =>
  historyTarget.value?.scope === 'school_overridable' ? effectiveSchoolId.value : undefined,
);

const historyQuery = useScopedInfiniteQuery<PolicyRevision>(
  () => [
    ...queryKeys.policies.revisions(policyScope.value, historyTarget.value?.key ?? ''),
    historyScopeId.value ?? 'global',
  ],
  async (cursor, signal) => {
    const key = historyTarget.value?.key;
    if (!key) {
      return { items: [], next: '' };
    }
    const parsedBefore = cursor ? Number(cursor) : undefined;
    const before =
      typeof parsedBefore === 'number' && Number.isFinite(parsedBefore) && parsedBefore > 0
        ? parsedBefore
        : undefined;
    const items = await api.listRevisions(key, historyScopeId.value, before, signal);
    const oldest = items.length >= 50 ? items.at(-1)?.revision : undefined;
    const next = typeof oldest === 'number' && oldest > 1 ? String(oldest) : '';
    return { items, next };
  },
  {
    immediate: true,
    keepRows: true,
    staleTime: 15_000,
    enabled: computed(() => session.state.value === 'member' && Boolean(historyTarget.value)),
  },
);

const historyItems = computed(() => {
  const key = historyTarget.value?.key;
  if (!key) return [];
  return historyQuery.items.value;
});
const historyLoading = computed(() => historyQuery.isFetching.value);
const historyError = computed(() => historyQuery.error.value);
const canLoadMoreHistory = computed(
  () => Boolean(historyQuery.next.value) && !historyQuery.appending.value,
);

function openHistory(desc: PolicyDescriptor) {
  historyTarget.value = desc;
  rollbackReason.value = '';
  rollbackError.value = '';
}

function loadMoreHistory() {
  if (!canLoadMoreHistory.value) return;
  void historyQuery.loadMore();
}

let lastRollbackFingerprint = '';
let lastRollbackKey = '';

async function executeRollback(targetRevision: number) {
  if (rollbackBusy.value) return;
  const desc = historyTarget.value;
  if (!desc) return;
  rollbackError.value = '';
  if (!validateAuditReason(rollbackReason.value)) {
    rollbackError.value = t('policyCenter.errors.reasonRequired');
    return;
  }
  const originScope = { ...policyScope.value };
  const originGen = policyScopeGen;
  const trimmedReason = rollbackReason.value.trim();
  const expectedRevision = currentRevision(desc);
  const targetSchool = desc.scope === 'school_overridable' ? effectiveSchoolId.value : undefined;
  const target = historyItems.value.find((record) => record.revision === targetRevision);
  if (!target || !window.confirm([
    t('policyCenter.actions.rollback'), desc.key,
    targetSchool ? t('policyCenter.scope.school', { school: targetSchool }) : t('policyCenter.scope.global'),
    `#${expectedRevision} → #${targetRevision}`,
    `${formatPolicyValue(currentValue(desc), desc.value_type)} → ${formatPolicyValue(target.value, desc.value_type)}`,
    trimmedReason,
  ].join('\n'))) return;
  const fp = JSON.stringify([originScope, desc.key, expectedRevision, targetRevision, trimmedReason, targetSchool ?? '']);
  if (fp !== lastRollbackFingerprint || !lastRollbackKey) {
    lastRollbackFingerprint = fp;
    lastRollbackKey = crypto.randomUUID();
  }
  rollbackBusy.value = true;
  try {
    const updated = await api.rollbackPolicy(
      desc.key,
      {
        expected_revision: expectedRevision,
        target_revision: targetRevision,
        reason: trimmedReason,
      },
      lastRollbackKey,
      targetSchool,
    );
    if (policyScopeGen !== originGen) return;
    lastRollbackFingerprint = '';
    lastRollbackKey = '';
    await queryClient.invalidateQueries({ queryKey: queryKeys.policies.all(originScope) });
    if (policyScopeGen !== originGen) return;
    saveSuccess.value = t('policyCenter.rolledBack', {
      key: updated.key,
      target: format.value.number(targetRevision),
      revision: format.value.number(updated.revision),
    });
    await Promise.all([schemaQuery.reload(), policiesQuery.reload()]);
    if (policyScopeGen !== originGen) return;
    syncDrafts(new Set([desc.key]));
    await historyQuery.reload();
  } catch (error) {
    if (policyScopeGen !== originGen) return;
    if (error instanceof ApiError && error.code === 'cancelled') {
      return;
    }
    if (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500) {
      lastRollbackFingerprint = '';
      lastRollbackKey = '';
    }
    rollbackError.value =
      error instanceof ApiError && error.status === 409
        ? t('policyCenter.errors.conflict')
        : errorText(errorCode(error));
  } finally {
    if (policyScopeGen === originGen) {
      rollbackBusy.value = false;
    }
  }
}

const hasAnyDirtyDraft = computed(() =>
  (schemaQuery.data.value ?? []).some((desc) => isDirty(desc)),
);

const leaveMessage = () =>
  saveBusy.value || rollbackBusy.value || hasAnyDirtyDraft.value
    ? t('page.common.leaveUnsaved')
    : '';
useLeaveGuard(leaveMessage);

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

const historyColumns = computed(() => [
  { dataIndex: 'revision', key: 'revision', title: t('policyCenter.history.revision'), width: 90 },
  { key: 'change', title: t('policyCenter.history.change') },
  { dataIndex: 'updated_by', key: 'updated_by', title: t('policyCenter.history.actor') },
  { dataIndex: 'reason', key: 'reason', title: t('policyCenter.history.reason') },
  { key: 'updated_at', title: t('policyCenter.history.time') },
  { key: 'actions', title: t('page.common.operation'), width: 120 },
]);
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
                  <div class="min-w-0 flex-1">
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

                    <div class="flex flex-wrap items-center gap-2">
                      <!-- bool -->
                      <Switch
                        v-if="desc.value_type === 'bool'"
                        :checked="Boolean(drafts[desc.key])"
                        :aria-label="desc.key"
                        @change="drafts[desc.key] = Boolean($event)"
                      />

                      <!-- enum -->
                      <Select
                        v-else-if="desc.value_type === 'enum'"
                        :value="String(drafts[desc.key] ?? '')"
                        class="w-52"
                        :aria-label="desc.key"
                        :options="(desc.enum_values ?? []).map((v) => ({ label: v, value: v }))"
                        @change="drafts[desc.key] = String($event)"
                      />

                      <!-- duration_seconds -->
                      <template v-else-if="desc.value_type === 'duration_seconds'">
                        <InputNumber
                          :value="scaledDuration(desc.key)"
                          :aria-label="desc.key"
                          class="w-36"
                          @update:value="updateScaledDuration(desc.key, $event)"
                        />
                        <Select
                          :value="durationUnits[desc.key] ?? 's'"
                          class="w-24"
                          :aria-label="t('policyCenter.unitLabel')"
                          :options="[
                            { label: 's', value: 's' },
                            { label: 'min', value: 'min' },
                            { label: 'h', value: 'h' },
                            { label: 'd', value: 'd' },
                          ]"
                          @change="durationUnits[desc.key] = String($event) as DurationUnit"
                        />
                        <span class="text-xs text-muted-foreground">
                          {{ `= ${format.number(Number(drafts[desc.key] ?? 0))} s` }}
                        </span>
                      </template>

                      <!-- bytes -->
                      <template v-else-if="desc.value_type === 'bytes'">
                        <InputNumber
                          :value="scaledBytes(desc.key)"
                          :aria-label="desc.key"
                          class="w-36"
                          @update:value="updateScaledBytes(desc.key, $event)"
                        />
                        <Select
                          :value="byteUnits[desc.key] ?? 'B'"
                          class="w-24"
                          :aria-label="t('policyCenter.unitLabel')"
                          :options="[
                            { label: 'B', value: 'B' },
                            { label: 'KiB', value: 'KiB' },
                            { label: 'MiB', value: 'MiB' },
                            { label: 'GiB', value: 'GiB' },
                          ]"
                          @change="byteUnits[desc.key] = String($event) as ByteUnit"
                        />
                        <span class="text-xs text-muted-foreground">
                          {{ `= ${format.bytes(Number(drafts[desc.key] ?? 0))}` }}
                        </span>
                      </template>

                      <!-- int -->
                      <InputNumber
                        v-else-if="desc.value_type === 'int'"
                        :value="Number(drafts[desc.key] ?? 0)"
                        :aria-label="desc.key"
                        class="w-40"
                        @update:value="drafts[desc.key] = $event === null ? 0 : Number($event)"
                      />

                      <!-- int_array -->
                      <Input
                        v-else-if="desc.value_type === 'int_array'"
                        :value="arrayText[desc.key] ?? ''"
                        :aria-label="desc.key"
                        class="w-64"
                        @update:value="updateIntArray(desc.key, $event)"
                      />

                      <!-- string -->
                      <Input
                        v-else
                        :value="String(drafts[desc.key] ?? '')"
                        :aria-label="desc.key"
                        class="w-64"
                        @update:value="drafts[desc.key] = $event"
                      />

                      <span
                        v-if="typeof desc.min === 'number' || typeof desc.max === 'number'"
                        class="text-xs text-muted-foreground"
                      >
                        {{ t('policyCenter.boundsHint', {
                          min: typeof desc.min === 'number' ? format.number(desc.min) : '-∞',
                          max: typeof desc.max === 'number' ? format.number(desc.max) : '∞',
                        }) }}
                      </span>
                    </div>

                    <p v-if="boundsError(desc)" class="mb-0 mt-1 text-xs text-destructive">
                      {{ boundsError(desc) }}
                    </p>
                  </div>

                  <div class="flex shrink-0 items-center gap-2">
                    <Button
                      size="small"
                      class="!inline-flex items-center gap-1 whitespace-nowrap"
                      :data-testid="`policy-history-${desc.key}`"
                      @click="openHistory(desc)"
                    >
                      <History class="size-3.5" aria-hidden="true" />
                      <span>{{ t('policyCenter.actions.history') }}</span>
                    </Button>
                    <Button
                      type="primary"
                      size="small"
                      class="!inline-flex items-center gap-1 whitespace-nowrap"
                      :disabled="!isDirty(desc) || Boolean(boundsError(desc))"
                      :data-testid="`policy-save-${desc.key}`"
                      @click="openSaveModal(desc)"
                    >
                      <Save class="size-3.5" aria-hidden="true" />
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
        <LifecyclePolicyCard />
      </TabPane>
    </Tabs>

    <!-- Diff Confirmation Modal -->
    <Modal
      :open="Boolean(saveTarget)"
      :title="t('policyCenter.diffModal.title')"
      :confirm-loading="saveBusy"
      :ok-button-props="{ disabled: saveConflict || saveBusy }"
      :ok-text="t('policyCenter.diffModal.confirm')"
      :cancel-text="t('page.common.cancel')"
      @ok="confirmSave"
      @cancel="saveTarget = null"
    >
      <div v-if="saveTarget" class="flex flex-col gap-3" data-testid="policy-diff-modal">
        <div class="rounded-lg bg-muted p-3 text-sm">
          <div class="font-medium">{{ saveTarget.key }}</div>
          <div class="mt-2 grid grid-cols-2 gap-2">
            <div>
              <div class="text-xs text-muted-foreground">{{ t('policyCenter.diffModal.before') }}</div>
              <code class="text-foreground">{{ formatPolicyValue(currentValue(saveTarget), saveTarget.value_type) }}</code>
            </div>
            <div>
              <div class="text-xs text-muted-foreground">{{ t('policyCenter.diffModal.after') }}</div>
              <code class="font-semibold text-primary">{{ formatPolicyValue(drafts[saveTarget.key], saveTarget.value_type) }}</code>
            </div>
          </div>
        </div>

        <Alert
          v-if="saveConflict"
          type="warning"
          show-icon
          :message="saveError"
          data-testid="policy-conflict-alert"
        >
          <template #action>
            <Button size="small" @click="reloadAfterConflict">
              {{ t('policyCenter.actions.reloadLatest') }}
            </Button>
          </template>
        </Alert>
        <Alert
          v-else-if="saveError"
          type="error"
          show-icon
          :message="saveError"
          data-testid="policy-error-alert"
        />

        <div class="flex flex-col gap-1">
          <label for="policy-save-reason" class="text-xs font-medium text-muted-foreground">
            {{ t('policyCenter.diffModal.reasonLabel') }}
          </label>
          <Input
            id="policy-save-reason"
            v-model:value="saveReason"
            :placeholder="t('policyCenter.diffModal.reasonPlaceholder')"
            data-testid="policy-reason-input"
          />
        </div>
      </div>
    </Modal>

    <!-- Revision History & Rollback Drawer -->
    <Drawer
      :open="Boolean(historyTarget)"
      :title="historyTarget ? t('policyCenter.history.title', { key: historyTarget.key }) : ''"
      :width="680"
      @close="historyTarget = null"
    >
      <div v-if="historyTarget" class="flex flex-col gap-3" data-testid="policy-history-drawer">
        <div class="flex flex-col gap-1">
          <label for="policy-rollback-reason" class="text-xs font-medium text-muted-foreground">
            {{ t('policyCenter.history.rollbackReasonLabel') }}
          </label>
          <Input
            id="policy-rollback-reason"
            v-model:value="rollbackReason"
            :placeholder="t('policyCenter.diffModal.reasonPlaceholder')"
            data-testid="policy-rollback-reason-input"
          />
        </div>

        <Alert v-if="rollbackError" type="error" show-icon :message="rollbackError" />
        <Alert v-if="historyError" type="error" show-icon :message="historyError" />

        <Table
          :columns="historyColumns"
          :data-source="historyItems"
          :loading="historyLoading"
          :pagination="false"
          :scroll="{ x: 'max-content' }"
          row-key="revision"
          size="small"
        >
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'change'">
              <code>{{ formatPolicyValue(record.previous_value, historyTarget.value_type) }}</code>
              <ArrowRight class="mx-1 inline size-3.5" aria-hidden="true" />
              <code class="font-semibold">{{ formatPolicyValue(record.value, historyTarget.value_type) }}</code>
            </template>
            <template v-else-if="column.key === 'updated_at'">
              {{ format.dateTime(record.updated_at) }}
            </template>
            <template v-else-if="column.key === 'actions'">
              <Button
                v-if="record.revision < currentRevision(historyTarget)"
                size="small"
                :loading="rollbackBusy"
                class="!inline-flex items-center gap-1 whitespace-nowrap"
                :data-testid="`policy-rollback-${record.revision}`"
                @click="executeRollback(record.revision)"
              >
                <RotateCcw class="size-3.5" aria-hidden="true" />
                <span>{{ t('policyCenter.actions.rollback') }}</span>
              </Button>
            </template>
          </template>
        </Table>
        <div v-if="canLoadMoreHistory" class="flex justify-center">
          <Button size="small" @click="loadMoreHistory">
            {{ t('page.common.loadMore') }}
          </Button>
        </div>
      </div>
    </Drawer>
  </AdminPage>
</template>
