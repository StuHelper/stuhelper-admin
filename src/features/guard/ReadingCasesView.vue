<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/guard';
import type { UserMatch } from '#/features/information-query/api';

import { computed, nextTick, onMounted, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Checkbox, Form, FormItem, Select, Space, Tag } from 'ant-design-vue';

import { userFromJump } from '#/features/information-query/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useMutation, useScopedInfiniteQuery, useTask } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { useHttp } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';

import { guardSchemas } from '#/shared/api/schemas/guard';

type Case = components['schemas']['ReadingCase'];
type Decision = components['schemas']['ReadingDecisionRequest'];

const base = '/api/v1/guard/admin/reading-cases';
const parsePage = parseSchema<components['schemas']['ReadingCasePage']>(guardSchemas, 'ReadingCasePage');
const parseCase = parseSchema<Case>(guardSchemas, 'ReadingCase');
const { t } = useI18n();
const http = useHttp();
const format = useFormat();
const errorText = useErrorText();
const current = ref<Case>();
const stage = ref<'open' | 'resolved'>('open');
const action = ref<Decision['action']>();
const principalQuery = useOptionalRouteQuery('principal', '', 'replace');
const initialPrincipal = principalQuery.value.trim();
const person = ref<UserMatch | undefined>(
  initialPrincipal ? userFromJump({ principalKey: initialPrincipal }) : undefined,
);
let selectionEpoch = 0;
const confirmed = ref(false);
const saved = ref(false);
const heading = ref<HTMLElement>();

function clearDraft() {
  action.value = undefined;
  confirmed.value = false;
}

function clearPrivate() {
  selectionEpoch += 1;
  current.value = undefined;
  clearDraft();
}

const cases = useScopedInfiniteQuery<Case>(
  (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "guard", "ReadingCasesView", "cases"], async (after, signal) => {
    const page = await http.json(base, parsePage, { query: { after, stage: stage.value, subject: person.value?.account }, signal });
    return { items: page.items, next: page.next_cursor ?? '' };
  },
  { onDenied: clearPrivate },
);
const opening = useTask({ onDenied: clearPrivate });
const deciding = useMutation({ onDenied: clearPrivate });
const busy = computed(() => cases.status.value === 'loading' || opening.busy.value || deciding.busy.value);
const error = computed(() => deciding.error.value || opening.error.value || cases.error.value);
const dirty = computed(() => Boolean(action.value));
useLeaveGuard(() => deciding.uncertain.value
  ? t('page.common.leaveUncertain')
  : (dirty.value ? t('page.common.leaveUnsaved') : ''));

const filters = computed(() => (['open', 'resolved'] as const).map((value) => ({
  value, label: t(`page.readingCases.filter.${value}`),
})));

const actions = computed(() => current.value?.allowed_actions.map((value) => ({
  value, label: t(`page.readingCases.action.${value}`),
})) ?? []);

async function open(id: string) {
  if (busy.value || deciding.uncertain.value) return;
  if (current.value?.id !== id && dirty.value && !window.confirm(t('page.common.leaveUnsaved'))) return;
  const detail = await opening.run(() => http.json(`${base}/${segment(id)}`, parseCase));
  if (detail) {
    const preserveDraft = current.value?.id === id;
    const newer = current.value?.revision !== detail.revision;
    current.value = detail;
    if (!preserveDraft) clearDraft();
    else if (newer) action.value = undefined;
    confirmed.value = false;
    deciding.dismiss();
    saved.value = false;
    await nextTick();
    heading.value?.focus();
  }
}

async function save() {
  const item = current.value;
  if (!item || busy.value) return;
  const epoch = selectionEpoch;
  saved.value = false;

  let updated: Case | undefined;
  if (deciding.uncertain.value) {
    updated = await deciding.retry() as Case | undefined;
  } else {
    const value = action.value;
    if (!value || !item.allowed_actions.includes(value) || (value === 'permanent' && !confirmed.value)) return;
    const payload: Decision = { action: value, expected_revision: item.revision };
    updated = await deciding.run(
      `reading-case:${item.id}:${JSON.stringify(payload)}`,
      payload,
      (body, key) => http.json(`${base}/${segment(item.id)}/decisions`, parseCase, { method: 'POST', key, body }),
    );
  }
  if (!updated || epoch !== selectionEpoch) return;
  current.value = updated;
  clearDraft();
  saved.value = true;
  // The decision moves the case to the resolved queue. Reload the active
  // filter and keep the committed detail visible as the operation receipt.
  await cases.reload();
  if (!current.value || epoch !== selectionEpoch) return;
  const latest = await opening.run(() => http.json(`${base}/${segment(item.id)}`, parseCase));
  if (latest && epoch === selectionEpoch) current.value = latest;
}

onMounted(() => {
  void cases.reload();
});
watch(person, () => {
  const nextAccount = person.value?.account?.trim() ?? '';
  if (principalQuery.value.trim() !== nextAccount) {
    principalQuery.value = nextAccount;
  }
  opening.clear();
  deciding.dismiss();
  saved.value = false;
  clearPrivate();
  void cases.reload();
}, { flush: 'sync' });
watch(principalQuery, (raw) => {
  const next = raw.trim();
  const currentAccount = person.value?.account ?? '';
  if (currentAccount === next) return;
  // Never discard an in-flight or uncertain decision when the same-route query changes.
  if (deciding.busy.value || deciding.uncertain.value) {
    principalQuery.value = currentAccount;
    return;
  }
  person.value = next ? userFromJump({ principalKey: next }) : undefined;
});
</script>

<template>
  <AdminPage :title="t('page.readingCases.title')">
    <div class="flex flex-col gap-4" :aria-busy="busy">
      <Alert v-if="error" type="error" role="alert" show-icon :message="errorText(error)" />
      <Alert v-if="saved" type="success" role="status" show-icon :message="t('page.readingCases.saved')" />
      <UserSearch v-model="person" selector :disabled="busy || dirty || deciding.uncertain.value" />
      <Space wrap>
        <Select
v-model:value="stage" class="w-48 max-w-full" :aria-label="t('page.readingCases.queueFilter')"
          :options="filters" :disabled="busy" @change="cases.reload"
/>
        <Button :disabled="busy" @click="cases.reload">{{ t('page.readingCases.refresh') }}</Button>
      </Space>
      <p v-if="busy" role="status">{{ t('page.readingCases.loading') }}</p>
      <p v-else-if="cases.items.value.length === 0">{{ t('page.readingCases.empty') }}</p>
      <div class="grid min-w-0 gap-4 lg:grid-cols-2">
        <section class="min-w-0" :aria-label="t('page.readingCases.title')">
          <ul class="flex flex-col gap-2">
            <li v-for="item in cases.items.value" :key="item.id">
              <button
type="button" class="bg-card hover:border-primary flex w-full flex-col gap-1 rounded border p-4 text-start"
                :aria-current="item.id === current?.id ? 'true' : undefined" :disabled="busy || deciding.uncertain.value"
                @click="open(item.id)"
>
                <bdi class="break-all">{{ item.id }}</bdi>
                <span><Tag>{{ t(`page.readingCases.stage.${item.stage}`) }}</Tag></span>
                <time :datetime="item.updated_at">{{ format.dateTime(item.updated_at) }}</time>
              </button>
            </li>
          </ul>
          <Button v-if="cases.next.value" class="mt-3" :loading="cases.appending.value" :disabled="busy" @click="cases.loadMore">
            {{ t('page.readingCases.more') }}
          </Button>
        </section>

        <Card v-if="current" class="min-w-0" :aria-label="t('page.readingCases.details')">
          <div class="flex min-w-0 flex-col gap-4">
            <div>
              <h2 ref="heading" tabindex="-1" class="break-all text-lg font-semibold"><bdi>{{ current.id }}</bdi></h2>
              <Tag>{{ t(`page.readingCases.state.${current.restriction.state}`) }}</Tag>
              <Tag>{{ t(`page.readingCases.stage.${current.stage}`) }}</Tag>
              <p v-if="current.restriction.until">
                {{ t('page.readingCases.until', { time: format.dateTime(current.restriction.until) }) }}
              </p>
            </div>
            <section v-if="current.appeal">
              <h3 class="font-semibold">{{ t('page.readingCases.appeal') }}</h3>
              <p class="whitespace-pre-wrap break-words">{{ current.appeal.message }}</p>
              <time :datetime="current.appeal.submitted_at">{{ format.dateTime(current.appeal.submitted_at) }}</time>
            </section>
            <section v-if="current.evidence">
              <h3 class="font-semibold">{{ t('page.readingCases.evidence') }}</h3>
              <p v-if="current.evidence.length === 0">{{ t('page.readingCases.noEvidence') }}</p>
              <ul v-else class="list-inside list-disc">
                <li v-for="item in current.evidence" :key="item.window">
                  {{ t('page.readingCases.coverage', { count: format.number(item.coverage), time: format.dateTime(item.window) }) }}
                </li>
              </ul>
            </section>
            <section v-if="current.audit?.length">
              <h3 class="font-semibold">{{ t('page.readingCases.audit') }}</h3>
              <ul class="flex flex-col gap-2">
                <li v-for="item in current.audit" :key="`${item.at}-${item.action}`" class="break-words">
                  <time :datetime="item.at">{{ format.dateTime(item.at) }}</time>
                  <span class="ms-2">{{ t(`page.readingCases.action.${item.action}`) }}</span>
                </li>
              </ul>
            </section>

            <Form v-if="actions.length > 0 || deciding.uncertain.value" layout="vertical" @submit.prevent="save">
              <FormItem :label="t('page.readingCases.decision')" html-for="reading-case-decision">
                <Select
id="reading-case-decision" v-model:value="action" :aria-label="t('page.readingCases.decision')"
                  :options="actions" :disabled="busy || deciding.uncertain.value" @change="confirmed = false"
/>
              </FormItem>
              <FormItem v-if="action === 'permanent'">
                <Checkbox v-model:checked="confirmed" :disabled="busy || deciding.uncertain.value">
                  {{ t('page.readingCases.confirmPermanent') }}
                </Checkbox>
              </FormItem>
              <Space wrap>
                <Button
type="primary" html-type="submit" :loading="deciding.busy.value"
                  :disabled="busy || (!deciding.uncertain.value && (!action || (action === 'permanent' && !confirmed)))"
>
                  {{ t(deciding.uncertain.value ? 'page.readingCases.retryDecision' : 'page.readingCases.save') }}
                </Button>
                <Button :disabled="busy || deciding.uncertain.value" @click="open(current.id)">{{ t('page.readingCases.refreshDetails') }}</Button>
              </Space>
            </Form>
          </div>
        </Card>
      </div>
    </div>
  </AdminPage>
</template>
