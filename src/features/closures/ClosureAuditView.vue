<script setup lang="ts">
import type { SelectValue } from 'ant-design-vue/es/select';

import type { ClosureAuditEvent } from './audit-api';

import type { ApiError } from '#/shared/api/errors';
import type { Candidate } from '#/shared/ui/admin-candidates';

import { computed, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Select, Table } from 'ant-design-vue';

import { errorCode } from '#/shared/api/errors';
import { useScopedInfiniteQuery } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { useSession } from '#/shared/session';
import { createCandidateControl } from '#/shared/ui/admin-candidates';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { useClosureAudit } from './audit-api';
import { closureReference } from './closure-reference';

const { t, te } = useI18n();
const format = useFormat();
const session = useSession();
const audit = useClosureAudit();
const errorText = useErrorText();
const control = createCandidateControl();
const selectedClosure = useOptionalRouteQuery('closure', '');
const accessError = ref('');

function clear(preserveSelection = false) {
  if (!preserveSelection) selectedClosure.value = '';
  accessError.value = '';
  control.clear();
  recent.clear();
  filtered.clear();
}

function deny(cause: ApiError) {
  clear(false);
  accessError.value = errorCode(cause);
}

const authorized = { onDenied: deny };
const recent = useScopedInfiniteQuery<ClosureAuditEvent>((s) => [s.principalId ?? 'anon', 'actor', "closures", "ClosureAuditView", "recent"], (after, signal) => audit('', after, signal), authorized);
const filtered = useScopedInfiniteQuery<ClosureAuditEvent>((s) => [s.principalId ?? 'anon', 'actor', "closures", "ClosureAuditView", "filtered"], (after, signal) => audit(selectedClosure.value, after, signal), authorized);
const records = computed(() => selectedClosure.value ? filtered : recent);
const owner = computed(() => session.state.value === 'member' ? session.session.value?.profile.id : undefined);

function actionLabel(action: string) {
  const auditKey = `page.closureAudit.actions.${action}`;
  const stepKey = `page.closures.steps.${action}`;
  if (te(auditKey)) return t(auditKey);
  return te(stepKey) ? t(stepKey) : t('page.closureAudit.actions.other');
}

function blockerLabel(blocker?: string) {
  const key = `page.closures.blockers.${blocker}`;
  return blocker && te(key) ? t(key) : '—';
}

const choices = computed(() => {
  const seen = new Set<string>();
  const items: Candidate[] = [];
  for (const record of recent.items.value) {
    if (seen.has(record.closure_id)) continue;
    seen.add(record.closure_id);
    items.push({
      value: record.closure_id,
      label: `${format.value.dateTime(record.created_at)} · ${actionLabel(record.action)} · \u2068${closureReference(record.closure_id)}\u2069`,
    });
  }
  return items;
});
const options = computed(() => control.options(choices.value));
const selected = computed(() => options.value[choices.value.findIndex(({ value }) => value === selectedClosure.value)]?.value);

function showCase(value: SelectValue) {
  if (value === undefined) {
    selectedClosure.value = '';
    return;
  }
  if (typeof value !== 'string') return;
  const id = control.identify(value, choices.value);
  if (!id || id === selectedClosure.value) return;
  selectedClosure.value = id;
}

function moreChoices(event: Event) {
  const list = event.target;
  if (
    list instanceof HTMLElement &&
    recent.status.value === 'ready' &&
    recent.next.value &&
    list.scrollTop + list.clientHeight >= list.scrollHeight - 16
  ) void recent.loadMore();
}

function retryAccess() {
  accessError.value = '';
  void recent.reload();
  if (selectedClosure.value) void filtered.reload();
}

watch(owner, (account, prevAccount) => {
  const preserveInitial = prevAccount === undefined;
  clear(preserveInitial);
  if (account) {
    void recent.reload();
    if (selectedClosure.value) void filtered.reload();
  }
}, { flush: 'sync', immediate: true });

watch(selectedClosure, (next, prev) => {
  if (next === prev || !owner.value) return;
  if (next) {
    void filtered.reload();
  } else {
    filtered.clear();
    void recent.reload();
  }
});

const columns = computed(() => [
  { key: 'time', title: t('page.audit.time') },
  { key: 'closure', title: t('page.closures.closureId') },
  { key: 'action', title: t('page.audit.action') },
  { key: 'blocker', title: t('page.closures.blocker') },
]);
</script>

<template>
  <AdminPage :title="t('page.closureAudit.title')">
    <div class="flex flex-col gap-4">
      <LoadState
        v-if="accessError"
        status="error"
        :error="accessError"
        @retry="retryAccess"
      />
      <template v-else>
        <Card v-if="options.length > 0" :bordered="false">
          <Form layout="vertical" @submit.prevent>
            <FormItem :label="t('page.closureAudit.requestFilter')" html-for="closure-audit-request">
              <Select
                id="closure-audit-request"
                :value="selected"
                :options="options"
                :aria-label="t('page.closureAudit.requestFilter')"
                :placeholder="t('page.common.all')"
                class="max-w-lg"
                show-search
                allow-clear
                option-filter-prop="label"
                @change="showCase"
                @popup-scroll="moreChoices"
              />
            </FormItem>
          </Form>
        </Card>
        <Card :bordered="false">
          <LoadState
            v-if="records.items.value.length === 0"
            :status="records.status.value === 'idle' ? 'loading' : records.status.value"
            :error="records.error.value"
            :empty="true"
            :empty-text="t('page.audit.empty')"
            @retry="records.reload"
          />
          <template v-else>
            <Table
              :columns="columns"
              :data-source="records.items.value"
              :pagination="false"
              :scroll="{ x: 640 }"
              row-key="id"
              size="small"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'time'">{{ format.dateTime(record.created_at) }}</template>
                <bdi v-else-if="column.key === 'closure'" class="font-mono text-xs">{{ closureReference(record.closure_id) }}</bdi>
                <template v-else-if="column.key === 'action'">{{ actionLabel(record.action) }}</template>
                <template v-else-if="column.key === 'blocker'">{{ blockerLabel(record.blocker) }}</template>
              </template>
            </Table>
            <Alert
              v-if="records.error.value"
              class="mt-3"
              type="error"
              show-icon
              :message="errorText(records.error.value)"
              role="alert"
            />
            <div v-if="records.next.value" class="mt-4 flex justify-center">
              <Button :loading="records.appending.value" @click="records.loadMore">{{ t('page.common.loadMore') }}</Button>
            </div>
          </template>
        </Card>
      </template>
    </div>
  </AdminPage>
</template>
