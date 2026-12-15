<script setup lang="ts">
import AmountDraft from '#/shared/ui/AmountDraft.vue';
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import type { MembershipPlan } from './api';

import type { Category, Coverage, CoverageRule } from '#/features/resources/api';

import { scopedKey, staleTimes } from '@stuhelper/sdk/query-keys';
import { computed, nextTick, reactive, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Drawer, Form, FormItem, Input, Popconfirm, Select, Table, Tag, TreeSelect } from 'ant-design-vue';

import { useCampus } from '#/features/academic/campus';
import { localName, useResourcesApi } from '#/features/resources/api';
import { errorCode } from '#/shared/api/errors';
import { useMutation, useScopedQuery } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery, useOptionalRouteQuery } from '#/shared/route-query';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape } from '#/shared/ui/popupEscape';

import { minorText, newBillingConfigId, parseMinor, useBillingAdmin } from './api';
import { durationEditor, secondsPerDay, useDurationLabel } from './duration';
import { useMoney } from './money';

/**
 * Membership plans and the resources each plan covers. Billing owns the plan's
 * name, period and prices; the resources module owns its coverage. A plan
 * without coverage cannot be bought, so the table shows both side by side.
 * Both writes send the version or revision that was read, and a concurrent
 * change is rejected instead of overwritten.
 */
const { locale, t } = useI18n();
const format = useFormat();
const money = useMoney();
const errorText = useErrorText();
const billing = useBillingAdmin();
const resources = useResourcesApi();
const campus = useCampus();
const durationLabel = useDurationLabel();

const statusFilter = useEnumRouteQuery('status', ['', 'enabled', 'disabled'] as const, '');
const planParam = useOptionalRouteQuery('plan', '');

const plansQuery = useScopedQuery<MembershipPlan[]>(
  (scope) => scopedKey(scope, 'billing', 'membership-plans'),
  (signal) => billing.plans(signal),
  { immediate: true, staleTime: staleTimes.sensitive },
);
const plans = computed<MembershipPlan[]>({
  get: () => plansQuery.data.value ?? [],
  set: (value) => { plansQuery.data.value = value; },
});
const coverageQuery = useScopedQuery<Map<string, Coverage | null | string>>(
  (scope) => scopedKey(scope, 'resources', 'membership-coverage'),
  async (signal) => {
    const next = new Map<string, Coverage | null | string>();
    await Promise.all(plans.value.map(async (plan) => {
      try {
        next.set(plan.id, await resources.coverage(plan.id, signal));
      } catch (error) {
        next.set(plan.id, errorCode(error) === 'not_found' ? null : errorCode(error));
      }
    }));
    return next;
  },
  {
    immediate: true,
    keepData: true,
    enabled: () => plansQuery.status.value === 'ready' && plans.value.length > 0,
    staleTime: staleTimes.sensitive,
    structuralSharing: false,
  },
);
const coverage = computed<Map<string, Coverage | null | string>>({
  get: () => coverageQuery.data.value ?? new Map<string, Coverage | null | string>(),
  set: (value) => { coverageQuery.data.value = value; },
});
const status = computed<'error' | 'loading' | 'ready'>(() => {
  if (plansQuery.status.value === 'error') return 'error';
  if (plansQuery.status.value === 'ready') return 'ready';
  return 'loading';
});
const loadError = computed(() => plansQuery.error.value);

const visiblePlans = computed(() => {
  if (statusFilter.value === 'enabled') return plans.value.filter((plan) => plan.enabled);
  if (statusFilter.value === 'disabled') return plans.value.filter((plan) => !plan.enabled);
  return plans.value;
});
const statusFilterOptions = computed(() => [
  { value: '', label: t('page.common.all') },
  { value: 'enabled', label: t('page.billing.config.enabled') },
  { value: 'disabled', label: t('page.billing.config.disabled') },
]);

async function load() {
  await plansQuery.reload();
  if (plansQuery.status.value === 'ready' && plans.value.length > 0) {
    await coverageQuery.reload();
  }
}

// Plan drawer. Prices are typed as points and yuan-style Ivory; at least one is required.
const editing = ref(false);
const isNew = ref(false);
const form = reactive({ id: '', name: '', validSeconds: 30 * secondsPerDay, enabled: true, points: undefined as number | undefined, ivory: '', version: 0 });
const original = ref<typeof form>();
const validity = computed(() => durationEditor(original.value?.validSeconds));
const write = useMutation();
const planComparing = ref(false);
const success = ref('');
const locked = computed(() => write.busy.value || write.uncertain.value);
const dirty = computed(() => editing.value && JSON.stringify(form) !== JSON.stringify(original.value));

function planSnapshot(plan?: MembershipPlan, id = '') {
  return plan
    ? { id: plan.id, name: plan.name, validSeconds: plan.valid_seconds, enabled: plan.enabled, points: plan.points ?? undefined, ivory: plan.ivory_minor ? minorText(plan.ivory_minor) : '', version: plan.version }
    : { id, name: '', validSeconds: 30 * secondsPerDay, enabled: true, points: undefined, ivory: '', version: 0 };
}

function edit(plan?: MembershipPlan) {
  editing.value = true;
  isNew.value = !plan;
  planComparing.value = false;
  success.value = '';
  write.dismiss();
  Object.assign(form, planSnapshot(plan, plan ? undefined : newBillingConfigId('membership')));
  original.value = { ...form };
  planParam.value = plan?.id ?? '';
}
function close() {
  if (!locked.value) {
    editing.value = false;
    planParam.value = '';
  }
}

watch(
  [() => plansQuery.status.value, plans, planParam],
  ([queryStatus, list, targetId]) => {
    if (queryStatus !== 'ready' || !targetId || editing.value || covering.value) return;
    const match = list.find((item) => item.id === targetId);
    if (match) edit(match);
  },
  { immediate: true },
);

const ivory = computed(() => (form.ivory.trim() ? parseMinor(form.ivory) : null));
const ready = computed(() =>
  (form.points == null || (Number.isSafeInteger(form.points) && form.points > 0)) &&
  validity.value.valid(form.validSeconds, 1) && !!form.name.trim() && ivory.value !== undefined && ivory.value !== 0 && (!!form.points || !!ivory.value));
async function save() {
  if (!ready.value) return;
  const body: MembershipPlan = { id: form.id, name: form.name.trim(), valid_seconds: form.validSeconds, enabled: form.enabled, points: form.points || null, ivory_minor: ivory.value ?? null, version: form.version };
  const result = await write.run(`plan:${body.id}:${body.version}`, body, (value, key) => billing.savePlan(value, key));
  if (result) savedPlan(result);
}
function savedPlan(result: MembershipPlan) {
  const prevCoverage = new Map(coverage.value);
  plans.value = plans.value.some((plan) => plan.id === result.id) ? plans.value.map((plan) => (plan.id === result.id ? result : plan)) : [...plans.value, result];
  if (!prevCoverage.has(result.id)) {
    prevCoverage.set(result.id, null);
    coverage.value = prevCoverage;
  }
  const wasNew = isNew.value;
  form.version = result.version;
  isNew.value = false;
  planComparing.value = false;
  original.value = { ...form };
  if (!wasNew) planParam.value = result.id;
  success.value = t('page.common.saved');
}
async function reloadPlanCompare() {
  await load();
  if (status.value !== 'ready') return;
  const latest = plans.value.find((plan) => plan.id === form.id);
  if (latest) form.version = latest.version;
  original.value = planSnapshot(latest, form.id);
  write.dismiss();
  planComparing.value = true;
}

// Stopping sales keeps the plan's terms and orders; memberships already bought keep their period.
const removal = useMutation();
async function stop(plan: MembershipPlan) {
  const result = await removal.run(`plan-delete:${plan.id}:${plan.version}`, plan.id, (id, key) => billing.deletePlan(id, key));
  if (result) await load();
}
async function retryStop() {
  if (await removal.retry()) await load();
}

// Coverage drawer. The served school is fixed; each rule may narrow it to one
// folder (exactly that folder, not its subfolders) and/or one category.
type RuleRow = { category?: string; directory?: string; school: string };
const covering = shallowRef<MembershipPlan>();
const rows = ref<RuleRow[]>([]);
const revision = ref(0);
const coverBaseline = ref('');
const cover = useMutation();
const coverComparing = ref(false);
const coverSuccess = ref('');
const coverLocked = computed(() => cover.busy.value || cover.uncertain.value);
const coverDirty = computed(() => !!covering.value && JSON.stringify(rows.value) !== coverBaseline.value);
type Node = { children?: Node[]; title: string; value: string };

const optionsQuery = useScopedQuery<{ categories: Category[]; tree: Node[] }>(
  (scope) => scopedKey(scope, 'resources', 'membership-coverage-options', { locale: locale.value, school: campus.id.value }),
  async (signal) => {
    const [list, folders] = await Promise.all([resources.categories(signal, true), folderTree(campus.id.value, signal)]);
    return { categories: list, tree: folders };
  },
  { immediate: false, staleTime: staleTimes.directory },
);
const categories = computed(() => optionsQuery.data.value?.categories ?? []);
const tree = computed(() => optionsQuery.data.value?.tree ?? []);
const campusOptionsError = ref('');
const optionsError = computed(() => campusOptionsError.value || optionsQuery.error.value);

async function openCoverage(plan: MembershipPlan) {
  covering.value = plan;
  coverComparing.value = false;
  coverSuccess.value = '';
  cover.dismiss();
  const current = coverage.value.get(plan.id);
  const known = current && typeof current === 'object' ? current : undefined;
  revision.value = known?.revision ?? 0;
  rows.value = (known?.rules ?? []).map((rule) => ({ school: rule.school_id, directory: rule.directory_id, category: rule.category_id }));
  coverBaseline.value = JSON.stringify(rows.value);
  await loadOptions();
}
async function loadOptions() {
  campusOptionsError.value = '';
  if (campus.status.value !== 'ready') {
    await campus.load();
    await nextTick();
  }
  if (campus.status.value !== 'ready') {
    campusOptionsError.value = campus.failure.value || 'unavailable';
    return;
  }
  await optionsQuery.reload();
}
// Folders are read level by level across pages with bounded concurrency; at most 1000 are listed.
async function folderTree(school: string, signal?: AbortSignal) {
  let budget = 1000;
  const concurrency = 5;
  async function level(parent?: string): Promise<Node[]> {
    const nodes: Node[] = [];
    let after = '';
    for (let pageIndex = 0; pageIndex < 20 && budget > 0; pageIndex++) {
      const page = await resources.directories({
        school_id: school,
        parent_id: parent,
        after: after || undefined,
        limit: 100,
      }, signal);
      for (const item of page.items) {
        if (budget <= 0) break;
        budget--;
        nodes.push({ value: item.id, title: localName(item.names ?? {}, locale.value) || item.id });
      }
      if (!page.next_cursor || page.next_cursor === after) break;
      after = page.next_cursor;
    }
    return nodes;
  }
  const roots = await level();
  const queue = [...roots];
  for (let index = 0; index < queue.length && budget > 0;) {
    const batch = queue.slice(index, index + concurrency);
    index += batch.length;
    const children = await Promise.all(batch.map((node) => level(node.value)));
    batch.forEach((parent, offset) => {
      const list = children[offset];
      if (list?.length) {
        parent.children = list;
        queue.push(...list);
      }
    });
  }
  return roots;
}
function addRule() {
  rows.value = [...rows.value, { school: campus.id.value }];
}
function removeRule(index: number) {
  rows.value = rows.value.filter((_, at) => at !== index);
}
const coverReady = computed(() => rows.value.length <= 100 && rows.value.every((row) => !!row.school));
async function saveCoverage() {
  const plan = covering.value;
  if (!plan || !coverReady.value) return;
  const rules: CoverageRule[] = rows.value.map((row) => ({ school_id: row.school, ...(row.directory ? { directory_id: row.directory } : {}), ...(row.category ? { category_id: row.category } : {}) }));
  const body: Coverage = { plan_id: plan.id, revision: revision.value, rules };
  const result = await cover.run(`coverage:${plan.id}:${body.revision}`, body, (value, key) => resources.saveCoverage(value, key));
  if (result) savedCoverage(result);
}
async function retryCoverage() {
  const result = (await cover.retry()) as Coverage | undefined;
  if (result) savedCoverage(result);
}
function savedCoverage(result: Coverage) {
  coverage.value = new Map(coverage.value).set(result.plan_id, result);
  revision.value = result.revision;
  coverComparing.value = false;
  coverBaseline.value = JSON.stringify(rows.value);
  coverSuccess.value = t('page.common.saved');
}
async function reloadCoverageCompare() {
  const plan = covering.value;
  if (!plan) return;
  await load();
  if (status.value !== 'ready') return;
  const current = coverage.value.get(plan.id);
  const known = current && typeof current === 'object' ? current : undefined;
  revision.value = known?.revision ?? 0;
  coverBaseline.value = JSON.stringify((known?.rules ?? []).map((rule) => ({ school: rule.school_id, directory: rule.directory_id, category: rule.category_id })));
  cover.dismiss();
  coverComparing.value = true;
}
function closeCoverage() {
  if (!coverLocked.value) covering.value = undefined;
}

useLeaveGuard(() => {
  if (write.uncertain.value || cover.uncertain.value || removal.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || coverDirty.value || write.busy.value || cover.busy.value ? t('page.common.leaveUnsaved') : '';
});

const categoryName = (id: string) => {
  const found = categories.value.find((item) => item.id === id);
  return found ? localName(found.names ?? {}, locale.value) || id : id;
};
const prices = (plan: MembershipPlan) => new Intl.ListFormat(locale.value, { type: 'disjunction' }).format([plan.points ? money.points(plan.points) : '', plan.ivory_minor ? money.ivory(plan.ivory_minor) : ''].filter(Boolean));
const coverageText = (plan: MembershipPlan) => {
  const value = coverage.value.get(plan.id);
  if (value === undefined) return '';
  if (typeof value === 'string') return t('page.billing.memberships.coverageUnavailable');
  if (!value?.rules.length) return t('page.billing.memberships.noCoverage');
  return t('page.billing.memberships.ruleCount', { count: format.value.number(value.rules.length) });
};
const savedPlanSummary = computed(() => {
  const current = plans.value.find((plan) => plan.id === form.id);
  if (!current) return t('page.common.empty');
  return `${current.name} · ${prices(current)} · ${durationLabel(current.valid_seconds)}`;
});
const savedCoverageSummary = computed(() => (covering.value ? coverageText(covering.value) : ''));
const columns = computed(() => [
  { key: 'name', dataIndex: 'name', title: t('page.billing.memberships.name') },
  { key: 'enabled', title: t('page.common.status') },
  { key: 'price', title: t('page.billing.config.price') },
  { key: 'valid', title: t('page.billing.config.validity') },
  { key: 'coverage', title: t('page.billing.memberships.coverage') },
  { key: 'action', title: t('page.common.operation') },
]);
</script>

<template>
  <AdminPage :title="t('page.billing.memberships.title')" :description="t('page.billing.memberships.intro')">
    <Card :bordered="false">
      <LoadState v-if="status !== 'ready'" :status="status" :error="loadError" @retry="load" />
      <template v-else>
        <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
          <Button @click="edit()">{{ t('page.billing.memberships.new') }}</Button>
          <Select
            v-model:value="statusFilter"
            class="min-w-40"
            :aria-label="t('page.common.status')"
            :options="statusFilterOptions"
          />
        </div>
        <MutationAlert class="mb-3" :busy="removal.busy.value" :error="removal.error.value" :uncertain="removal.uncertain.value" @retry="retryStop" />
        <Table :columns="columns" :data-source="visiblePlans" :pagination="false" row-key="id" size="middle" :scroll="{ x: 860 }" :locale="{ emptyText: t('page.common.empty') }">
          <template #bodyCell="{ column, record }">
            <template v-if="column.key === 'enabled'"><Tag :color="record.enabled ? 'green' : undefined">{{ t(record.enabled ? 'page.billing.config.enabled' : 'page.billing.config.disabled') }}</Tag></template>
            <template v-else-if="column.key === 'price'">{{ prices(record as MembershipPlan) }}</template>
            <template v-else-if="column.key === 'valid'">{{ durationLabel(record.valid_seconds) }}</template>
            <template v-else-if="column.key === 'coverage'">
              <Tag :color="coverage.get(record.id) && typeof coverage.get(record.id) === 'object' && (coverage.get(record.id) as Coverage).rules.length > 0 ? 'blue' : 'orange'">{{ coverageText(record as MembershipPlan) }}</Tag>
            </template>
            <template v-else-if="column.key === 'action'">
              <Button type="link" size="small" @click="edit(record as MembershipPlan)">{{ t('page.common.edit') }}</Button>
              <Button type="link" size="small" @click="openCoverage(record as MembershipPlan)">{{ t('page.billing.memberships.editCoverage') }}</Button>
              <Popconfirm v-if="record.enabled" :title="t('page.billing.memberships.stopConfirm')" @confirm="stop(record as MembershipPlan)">
                <Button type="link" size="small" danger :disabled="removal.busy.value || removal.uncertain.value">{{ t('page.billing.memberships.stop') }}</Button>
              </Popconfirm>
            </template>
          </template>
        </Table>
      </template>
    </Card>

    <Drawer :open="editing" :width="560" :title="t(isNew ? 'page.billing.memberships.new' : 'page.billing.memberships.edit')" :mask-closable="false" destroy-on-close @close="close">
      <Form layout="vertical" @submit.prevent="save">
        <Alert v-if="planComparing" class="mb-4" type="info" show-icon :message="t('page.common.compareNotice')" :description="savedPlanSummary" />
        <FormItem :label="t('page.billing.memberships.name')" required :extra="t('page.billing.memberships.nameHint')" html-for="plan-name">
          <Input id="plan-name" v-model:value="form.name" :maxlength="128" :disabled="locked" autocomplete="off" />
        </FormItem>
        <FormItem :label="t(validity.days ? 'page.billing.memberships.days' : 'page.billing.config.validSeconds')" required html-for="plan-days">
          <NumericDraft
            id="plan-days"
            :before="validity.before"
            :value="validity.amount(form.validSeconds)"
            :minimum="1"
            :maximum="validity.maximum"
            :disabled="locked"
            @update:value="form.validSeconds = validity.seconds($event)"
          />
        </FormItem>
        <FormItem :label="t('page.billing.memberships.pointsPrice')" :extra="t('page.billing.memberships.priceHint')" html-for="plan-points">
          <NumericDraft :before="original?.points" :optional="!!ivory" id="plan-points" v-model:value="form.points" :minimum="1" :disabled="locked" />
        </FormItem>
        <FormItem :label="t('page.billing.memberships.ivoryPrice')" :validate-status="ivory === undefined || ivory === 0 ? 'error' : undefined" :help="ivory === undefined || ivory === 0 ? t('page.billing.memberships.ivoryInvalid') : undefined" html-for="plan-ivory">
          <AmountDraft :before="original?.ivory" :invalid="ivory === undefined || ivory === 0 || (!form.points && !ivory)" id="plan-ivory" v-model:value="form.ivory" :disabled="locked" inputmode="decimal" autocomplete="off" />
        </FormItem>
        <FormItem>
          <Checkbox v-model:checked="form.enabled" :disabled="locked">{{ t('page.billing.memberships.onSale') }}</Checkbox>
        </FormItem>
        <MutationAlert :busy="write.busy.value" :error="write.error.value" :uncertain="write.uncertain.value" :success="success" @retry="async () => { const result = (await write.retry()) as MembershipPlan | undefined; if (result) savedPlan(result); }" />
        <div class="mt-4 flex gap-2">
          <Button type="primary" html-type="submit" :loading="write.busy.value" :disabled="!ready || !dirty || write.uncertain.value">{{ t('page.common.save') }}</Button>
          <Button v-if="write.error.value === 'billing_conflict'" :disabled="locked" @click="reloadPlanCompare">{{ t('page.common.reloadCompare') }}</Button>
        </div>
      </Form>
    </Drawer>

    <Drawer :open="!!covering" :width="640" :title="covering ? t('page.billing.memberships.coverageTitle', { name: covering.name }) : ''" :mask-closable="false" destroy-on-close @close="closeCoverage">
      <div v-if="covering" class="flex flex-col gap-3">
        <Alert v-if="coverComparing" type="info" show-icon :message="t('page.common.compareNotice')" :description="savedCoverageSummary" />
        <p class="text-muted-foreground text-sm">{{ t('page.billing.memberships.coverageIntro') }}</p>
        <Alert v-if="optionsError" type="error" show-icon :message="errorText(optionsError)">
          <template #action><Button size="small" @click="loadOptions">{{ t('page.common.retry') }}</Button></template>
        </Alert>
        <p v-if="rows.length === 0" class="text-sm">{{ t('page.billing.memberships.noRules') }}</p>
        <fieldset v-for="(row, index) in rows" :key="index" class="flex flex-wrap items-end gap-2 rounded border p-3">
          <legend class="px-1 text-sm">{{ t('page.billing.memberships.rule', { index: format.number(index + 1) }) }}</legend>
          <label class="flex min-w-48 flex-1 flex-col gap-1 text-sm">
            {{ t('page.billing.memberships.directory') }}
            <TreeSelect v-model:value="row.directory" :tree-data="tree" allow-clear tree-default-expand-all :placeholder="t('page.billing.memberships.anyDirectory')" :disabled="coverLocked" :aria-label="t('page.billing.memberships.directory')" @keydown.esc="stopExpandedSelectEscape" />
          </label>
          <label class="flex min-w-48 flex-1 flex-col gap-1 text-sm">
            {{ t('page.billing.memberships.category') }}
            <Select v-model:value="row.category" allow-clear :placeholder="t('page.billing.memberships.anyCategory')" :options="categories.map((item) => ({ value: item.id, label: categoryName(item.id) }))" :disabled="coverLocked" :aria-label="t('page.billing.memberships.category')" @keydown.esc="stopExpandedSelectEscape" />
          </label>
          <Button danger :disabled="coverLocked" @click="removeRule(index)">{{ t('page.billing.memberships.removeRule') }}</Button>
        </fieldset>
        <div><Button :disabled="coverLocked || rows.length >= 100 || !campus.id.value" @click="addRule">{{ t('page.billing.memberships.addRule') }}</Button></div>
        <MutationAlert :busy="cover.busy.value" :error="cover.error.value" :uncertain="cover.uncertain.value" :success="coverSuccess" @retry="retryCoverage" />
        <div class="flex gap-2">
          <Button type="primary" :loading="cover.busy.value" :disabled="!coverReady || !coverDirty || cover.uncertain.value" @click="saveCoverage">{{ t('page.common.save') }}</Button>
          <Button v-if="cover.error.value === 'conflict'" :disabled="coverLocked" @click="reloadCoverageCompare">{{ t('page.common.reloadCompare') }}</Button>
        </div>
      </div>
    </Drawer>
  </AdminPage>
</template>
