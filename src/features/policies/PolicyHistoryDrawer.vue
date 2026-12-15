<script setup lang="ts">
import type { PolicyDescriptor, PolicyRevision } from './api';
import { queryKeys } from '@stuhelper/sdk/query-keys';
import { useQueryClient } from '@tanstack/vue-query';
import { Alert, Button, Drawer, Input, Table } from 'ant-design-vue';
import { ArrowRight, RotateCcw } from 'lucide-vue-next';
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ApiError, errorCode } from '#/shared/api/errors';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useFormat } from '#/shared/format';
import { useSession } from '#/shared/session';
import { useErrorText } from '#/shared/ui/messages';
import { formatPolicyValue, usePolicyCenterApi, validateAuditReason } from './api';

const props = defineProps<{
  scope: { principalId: string; schoolId?: string };
  revision: number;
  current: unknown;
}>();
const emit = defineEmits<{ saved: [key: string, message: string] }>();
const historyTarget = defineModel<PolicyDescriptor | null>({ required: true });
const rollbackBusy = defineModel<boolean>('busy', { required: true });
const { t } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const errorText = useErrorText();
const queryClient = useQueryClient();
const session = useSession();
const api = usePolicyCenterApi(() => props.scope.schoolId);
const rollbackReason = ref('');
const rollbackError = ref('');
let policyScopeGen = 0;

watch(() => props.scope, () => {
  policyScopeGen++;
  lastRollbackFingerprint = '';
  lastRollbackKey = '';
  rollbackReason.value = '';
  rollbackError.value = '';
}, { flush: 'sync' });

const historyScopeId = computed(() =>
  historyTarget.value?.scope === 'school_overridable' ? props.scope.schoolId : undefined,
);

const historyQuery = useScopedInfiniteQuery<PolicyRevision>(
  () => [
    ...queryKeys.policies.revisions(props.scope, historyTarget.value?.key ?? ''),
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
    keepRows: false,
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

watch(historyTarget, () => {
  rollbackReason.value = '';
  rollbackError.value = '';
});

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
  const originScope = { ...props.scope };
  const originGen = policyScopeGen;
  const trimmedReason = rollbackReason.value.trim();
  const expectedRevision = props.revision;
  const targetSchool = desc.scope === 'school_overridable' ? props.scope.schoolId : undefined;
  const target = historyItems.value.find((record) => record.revision === targetRevision);
  if (!target || !(await confirm([
    t('policyCenter.actions.rollback'), desc.key,
    targetSchool ? t('policyCenter.scope.school', { school: targetSchool }) : t('policyCenter.scope.global'),
    `#${expectedRevision} → #${targetRevision}`,
    `${formatPolicyValue(props.current, desc.value_type)} → ${formatPolicyValue(target.value, desc.value_type)}`,
    trimmedReason,
  ].join('\n')))) return;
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
    emit('saved', desc.key, t('policyCenter.rolledBack', {
      key: updated.key,
      target: format.value.number(targetRevision),
      revision: format.value.number(updated.revision),
    }));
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
  <Drawer
    :open="Boolean(historyTarget)"
    :title="historyTarget ? t('policyCenter.history.title', { key: historyTarget.key }) : ''"
    :width="680"
    :closable="!rollbackBusy"
    :keyboard="!rollbackBusy"
    :mask-closable="!rollbackBusy"
    @close="historyTarget = null"
  >
    <div v-if="historyTarget" class="flex flex-col gap-3" data-testid="policy-history-drawer">
      <div v-if="historyItems.some(item => item.revision < revision)" class="flex flex-col gap-1">
        <label for="policy-rollback-reason" class="text-xs font-medium text-muted-foreground">
          {{ t('policyCenter.history.rollbackReasonLabel') }}
        </label>
        <Input
          id="policy-rollback-reason"
          v-model:value="rollbackReason"
          :disabled="rollbackBusy"
          :placeholder="t('policyCenter.diffModal.reasonPlaceholder')"
          data-testid="policy-rollback-reason-input"
        />
      </div>

      <Alert v-if="rollbackError" type="error" show-icon :message="rollbackError" />
      <Alert v-if="historyError" type="error" show-icon :message="errorText(historyError)">
        <template v-if="!historyItems.length" #action>
          <Button size="small" @click="historyQuery.reload">{{ t('page.common.retry') }}</Button>
        </template>
      </Alert>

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
              v-if="record.revision < revision"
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
</template>
