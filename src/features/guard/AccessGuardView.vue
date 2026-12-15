<script setup lang="ts">
import type { Category, PolicyHistoryEntry, PolicyLane } from './policyApi';

import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Tag } from 'ant-design-vue';

import { useScopedQuery, useScopedInfiniteQuery } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { useSchoolScope } from '#/shared/school-scope';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import MutationAlert from '#/shared/ui/MutationAlert.vue';

import ActionsEditor from './ActionsEditor.vue';
import CaptchaEditor from './CaptchaEditor.vue';
import CaptchaUsage from './CaptchaUsage.vue';
import { useGuardPolicyApi } from './policyApi';
import PolicyHistory from './PolicyHistory.vue';
import RuleImpact from './RuleImpact.vue';
import RulesEditor from './RulesEditor.vue';
import SignalEditor from './SignalEditor.vue';
import TideEditor from './TideEditor.vue';
import { usePolicyLane } from './usePolicyLane';

type Tab = 'history' | 'overview' | PolicyLane;
const { t } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const api = useGuardPolicyApi();
const { schoolId: urlSchoolId } = useSchoolScope();
const guardPolicyLink = computed(() =>
  urlSchoolId.value
    ? { path: '/system/policies', query: { module: 'guard', school: urlSchoolId.value } }
    : { path: '/system/policies', query: { module: 'guard' } },
);
const dashboard = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "guard", "AccessGuardView", "dashboard"], api.dashboard);
function refreshDashboard() {
  if (dashboard.data.value) void dashboard.reload();
}
const rules = usePolicyLane(api.rules, refreshDashboard);
const captcha = usePolicyLane(api.captcha, refreshDashboard);
const selected = useEnumRouteQuery<Tab>('tab', ['overview', 'rules', 'captcha', 'history'] as const, 'overview');
const viewingDraft = ref(false);
const selectedCategory = ref<Category>();
const modesValid = ref(true);
const tidesValid = ref(true);
const signalsValid = ref(true);
const captchaValid = ref(true);
const inputClass = 'ant-input w-full disabled:cursor-not-allowed disabled:opacity-60';

const tabs = computed(() => {
  const available: Tab[] = [];
  if (dashboard.data.value) available.push('overview');
  if (rules.state.value || dashboard.data.value) available.push('rules');
  if (captcha.state.value || dashboard.data.value) available.push('captcha');
  if (dashboard.data.value) available.push('history');
  return available;
});
const tab = computed(() => tabs.value.includes(selected.value) ? selected.value : tabs.value[0]);
const manager = computed(() => tab.value === 'rules' && rules.state.value ? rules
  : (tab.value === 'captcha' && captcha.state.value ? captcha : undefined));
const revisions = useScopedInfiniteQuery<PolicyHistoryEntry>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "guard", "AccessGuardView", "revisions"], async (before, signal) => {
  const lane = tab.value;
  if (lane !== 'rules' && lane !== 'captcha') return { items: [], next: '' };
  const page = await api.history(lane, before, signal);
  return { items: page.items, next: page.next_before ? String(page.next_before) : '' };
});
const rollbackOptions = computed(() => revisions.items.value.filter(item => item.revision < (manager.value?.state.value?.active.revision ?? 0)));
async function confirmRollback() {
  const current = manager.value;
  if (!current?.canRollback.value) return;
  if (await confirm([
    t('page.accessGuard.workflow.rollback'), t('policyCenter.scope.global'),
    t(`page.accessGuard.lane.${tab.value}`),
    `${current.state.value?.active.revision} → ${current.rollbackTarget.value}`,
  ].join('\n'))) void current.rollback();
}

function toggleRollback() {
  const current = manager.value;
  if (!current) return;
  current.rollbackOpen.value = !current.rollbackOpen.value;
  current.rollbackTarget.value = '';
  if (current.rollbackOpen.value) void revisions.reload();
}
const noPage = computed(() => [captcha.load.status.value, dashboard.status.value, rules.load.status.value].includes('loading') ? 'loading' : 'error');
const failure = computed(() => rules.write.error.value || captcha.write.error.value
  || [dashboard.error.value, rules.load.error.value, captcha.load.error.value].find((error) => error && error !== 'forbidden') || 'forbidden');
const displayRules = computed(() => rules.configuration.value ?? (viewingDraft.value && dashboard.data.value?.drafts.rules
  ? dashboard.data.value.drafts.rules.configuration : dashboard.data.value?.active.rules.configuration));
const displayCaptcha = computed(() => captcha.configuration.value ?? (viewingDraft.value && dashboard.data.value?.drafts.captcha
  ? dashboard.data.value.drafts.captcha.configuration : dashboard.data.value?.active.captcha.configuration));
const viewableDraft = computed(() => tab.value === 'rules' ? dashboard.data.value?.drafts.rules
  : (tab.value === 'captcha' ? dashboard.data.value?.drafts.captcha : undefined));
const visibleRevision = computed(() => manager.value?.state.value?.active
  ?? (tab.value === 'rules' ? dashboard.data.value?.active.rules : dashboard.data.value?.active.captcha));
const currentRules = computed(() => rules.state.value?.active.configuration ?? dashboard.data.value?.active.rules.configuration);
const categories = computed(() => [...new Set(displayRules.value?.actions.map((row) => row.category))]);
const actionMatrix = computed(() => {
  const actions = dashboard.data.value?.active.rules.configuration.actions ?? [];
  const cats = [...new Set(actions.map((row) => row.category))];
  return cats.map((cat) => {
    const levels: Record<number, string> = {};
    for (const row of actions) {
      if (row.category === cat) levels[row.level] = row.action;
    }
    return { category: cat, levels };
  });
});
const dispositionColor: Record<string, string> = {
  allow: 'green',
  rate_limit: 'gold',
  captcha: 'orange',
  suspend: 'red',
};
function jumpToCategory(cat: Category) {
  selectedCategory.value = cat;
  open('rules');
}
const category = computed(() => selectedCategory.value && categories.value.includes(selectedCategory.value) ? selectedCategory.value : categories.value[0]);
const readyToSave = computed(() => tab.value === 'rules' ? modesValid.value && tidesValid.value && signalsValid.value : captchaValid.value);

function open(target: Tab) {
  if (manager.value) manager.value.rollbackOpen.value = false;
  revisions.clear();
  viewingDraft.value = false;
  selected.value = target;
}

async function reloadAll() {
  await Promise.all([dashboard.reload(), rules.reload(), captcha.reload()]);
}

function save() {
  if (readyToSave.value) void manager.value?.save();
}

onMounted(reloadAll);
useLeaveGuard(() => rules.write.uncertain.value || captcha.write.uncertain.value
  ? t('page.common.leaveUncertain')
  : (rules.unsaved.value || captcha.unsaved.value || rules.write.busy.value || captcha.write.busy.value ? t('page.common.leaveUnsaved') : ''));
</script>

<template>
  <AdminPage :title="t('page.accessGuard.title')">
    <LoadState v-if="!tab" :status="noPage" :error="failure" @retry="reloadAll" />
    <div v-else class="grid min-w-0 gap-4">
      <nav class="flex flex-wrap gap-2" :aria-label="t('page.accessGuard.title')">
        <Button
          v-for="item in tabs"
          :key="item"
          :type="tab === item ? 'primary' : 'default'"
          :aria-pressed="tab === item"
          @click="open(item)"
        >
{{ t(`page.accessGuard.lane.${item}`) }}
</Button>
      </nav>
      <template v-if="tab === 'overview' && dashboard.data.value">
        <Alert v-if="dashboard.data.value.runtime.rules_shadow_only" type="info" :message="t('page.accessGuard.metrics.shadowOnly')" show-icon />
        <Card v-if="actionMatrix.length > 0" class="min-w-0" data-testid="guard-action-matrix">
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 class="m-0 text-lg font-semibold">{{ t('page.accessGuard.matrix.heading') }}</h2>
            <RouterLink :to="guardPolicyLink">
              <Button size="small">{{ t('page.accessGuard.matrix.runtimePolicies') }}</Button>
            </RouterLink>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="border-b border-border text-start text-xs text-muted-foreground">
                  <th class="p-2 text-start">{{ t('page.accessGuard.readingCategory') }}</th>
                  <th v-for="lvl in [0, 1, 2, 3, 4]" :key="lvl" class="p-2 text-start">
                    {{ t(`page.accessGuard.level.L${lvl}`) }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in actionMatrix"
                  :key="row.category"
                  class="border-b border-border/60 hover:bg-muted/50"
                >
                  <td class="p-2 font-medium">
                    <Button
                      type="link"
                      size="small"
                      class="!h-auto !p-0 font-medium"
                      @click="jumpToCategory(row.category)"
                    >
                      {{ t(`page.accessGuard.category.${row.category}`) }}
                    </Button>
                  </td>
                  <td v-for="lvl in [0, 1, 2, 3, 4]" :key="lvl" class="p-2">
                    <Tag v-if="row.levels[lvl]" :color="dispositionColor[row.levels[lvl]]">
                      {{ t(`page.accessGuard.disposition.${row.levels[lvl]}`) }}
                    </Tag>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
        <Card class="min-w-0">
          <h2 class="mb-3 text-lg font-semibold">{{ t('page.accessGuard.metrics.heading') }}</h2>
          <RuleImpact :rows="dashboard.data.value.shadow" />
        </Card>
        <CaptchaUsage :usage="dashboard.data.value.captcha_usage" />
      </template>
      <PolicyHistory v-else-if="tab === 'history'" />
      <template v-else>
        <Alert v-if="manager?.conflict.value" type="warning" role="alert" :message="t('page.accessGuard.conflict')" show-icon>
          <template #action>
            <Button size="small" @click="manager.reload">{{ t('page.accessGuard.reload') }}</Button>
          </template>
        </Alert>
        <MutationAlert
          v-else-if="manager"
          :busy="manager.write.busy.value"
          :error="manager.write.error.value"
          :uncertain="manager.write.uncertain.value"
          :success="manager.lastReceipt.value ? t(`page.accessGuard.workflow.receipt.${manager.lastReceipt.value}`) : undefined"
          @retry="manager.retry"
        />
        <div v-if="visibleRevision" class="flex flex-wrap items-center gap-3">
          <span>{{ t('page.accessGuard.workflow.activeRevision', { revision: format.number(visibleRevision.revision) }) }}</span>
          <span v-if="manager?.state.value?.draft">
            {{ t('page.accessGuard.workflow.draftRevision', { revision: format.number(manager.state.value.draft.revision) }) }}
          </span>
          <Button v-if="!manager && viewableDraft" :aria-pressed="viewingDraft" @click="viewingDraft = !viewingDraft">
            {{ t(viewingDraft ? 'page.accessGuard.workflow.viewActive' : 'page.accessGuard.workflow.viewDraft') }}
          </Button>
        </div>
        <template v-if="tab === 'rules' && displayRules && category">
          <Alert
            v-if="dashboard.data.value?.runtime.rules_shadow_only ?? true"
            type="info"
            :message="t('page.accessGuard.metrics.shadowOnly')"
            show-icon
          />
          <div class="grid gap-1">
            <label for="guard-reading-category">{{ t('page.accessGuard.readingCategory') }}</label>
            <select
id="guard-reading-category" :value="category" :class="inputClass" class="sm:w-80"
              @change="selectedCategory = ($event.target as HTMLSelectElement).value as Category"
            >
              <option v-for="value in categories" :key="value" :value="value">{{ t(`page.accessGuard.category.${value}`) }}</option>
            </select>
          </div>
          <RulesEditor
            :model-value="displayRules.rules" :category="category" :thresholds="dashboard.data.value?.auto_thresholds"
            :active-rules="currentRules?.rules" :disabled="!manager || manager.frozen.value"
            @update:model-value="rules.edit({ ...displayRules, rules: $event })" @validity="modesValid = $event"
          />
          <ActionsEditor
            :model-value="displayRules.actions" :category="category" :disabled="!manager || manager.frozen.value"
            @update:model-value="rules.edit({ ...displayRules, actions: $event })"
          />
          <TideEditor
            :active="currentRules?.tides" :model-value="displayRules.tides" :category="category" :disabled="!manager || manager.frozen.value"
            @update:model-value="rules.edit({ ...displayRules, tides: $event })" @validity="tidesValid = $event"
          />
          <SignalEditor
            :active="currentRules?.signals" :model-value="displayRules.signals" :disabled="!manager || manager.frozen.value"
            @update:model-value="rules.edit({ ...displayRules, signals: $event })" @validity="signalsValid = $event"
          />
        </template>
        <CaptchaEditor
v-else-if="tab === 'captcha' && displayCaptcha" :model-value="displayCaptcha" :read-only="!manager || manager.frozen.value"
          @update:model-value="captcha.edit" @validity="captchaValid = $event"
        />
        <div v-if="manager" class="flex flex-wrap gap-2">
          <Button type="primary" :disabled="!manager.dirty.value || !readyToSave || manager.frozen.value" @click="save">
            {{ t('page.accessGuard.workflow.saveDraft') }}
          </Button>
          <Button v-if="manager.state.value?.draft" :disabled="!manager.canPreview.value" @click="manager.runPreview">
            {{ t('page.accessGuard.workflow.preview') }}
          </Button>
          <Button
:disabled="manager.frozen.value || manager.dirty.value || (visibleRevision?.revision ?? 0) < 2"
            :aria-expanded="manager.rollbackOpen.value" @click="toggleRollback"
          >
{{ t('page.accessGuard.workflow.rollbackHeading') }}
</Button>
        </div>
        <Card v-if="manager?.preview.value" class="min-w-0">
          <h2 class="font-semibold">{{ t('page.accessGuard.workflow.previewHeading') }}</h2>
          <p class="my-2">
{{ t('page.accessGuard.workflow.previewWindow', {
            start: format.dateTime(manager.preview.value.sample_start), end: format.dateTime(manager.preview.value.sample_end),
          }) }}
</p>
          <dl class="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div v-for="row in manager.preview.value.levels" :key="row.level" :data-testid="`guard-level-L${row.level}`">
              <dt>{{ t(`page.accessGuard.level.L${row.level}`) }}</dt>
              <dd class="font-semibold">{{ format.number(row.accounts) }}</dd>
            </div>
          </dl>
          <RuleImpact :rows="manager.preview.value.rules" />
          <form class="mt-4 grid gap-2" @submit.prevent="manager.publish">
            <Button type="primary" html-type="submit" class="justify-self-start" :disabled="!manager.canPublish.value">
              {{ t('page.accessGuard.workflow.publish') }}
            </Button>
          </form>
        </Card>
        <Card v-if="manager?.rollbackOpen.value" :title="t('page.accessGuard.workflow.rollbackHeading')" class="min-w-0">
          <form class="grid gap-2" @submit.prevent="confirmRollback">
            <label for="guard-rollback-target">{{ t('page.accessGuard.workflow.rollbackTarget') }}</label>
            <select
              id="guard-rollback-target" v-model="manager.rollbackTarget.value" :class="inputClass" class="sm:w-72"
              :disabled="manager.frozen.value || revisions.status.value === 'loading'" required
            >
              <option value="" disabled>{{ t('page.accessGuard.workflow.rollbackTarget') }}</option>
              <option v-for="item in rollbackOptions" :key="item.revision" :value="item.revision">
                {{ t('page.accessGuard.history.revision', { revision: format.number(item.revision) }) }} · {{ format.dateTime(item.published_at) }}
              </option>
            </select>
            <LoadState v-if="revisions.status.value === 'error'" status="error" :error="revisions.error.value" @retry="revisions.retry" />
            <Button v-if="revisions.next.value" class="justify-self-start" :loading="revisions.appending.value" @click="revisions.loadMore">{{ t('page.common.loadMore') }}</Button>
            <Button type="primary" html-type="submit" class="justify-self-start" :disabled="!manager.canRollback.value">
              {{ t('page.accessGuard.workflow.rollback') }}
            </Button>
          </form>
        </Card>
      </template>
    </div>
  </AdminPage>
</template>
