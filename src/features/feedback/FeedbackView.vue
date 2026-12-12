<script setup lang="ts">
import type { components } from '@stuhelper/sdk/generated/moderation';
import type { Task } from '#/features/academic/api';
import type { UserMatch } from '#/features/information-query/api';

import { computed, onMounted, ref, shallowRef, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Alert, Button, Card, Form, FormItem, Select, Space, Tag, Textarea } from 'ant-design-vue';

import { useAcademicAdmin } from '#/features/academic/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { parseAccountIdentifier } from '#/shared/account-jump';
import { saveBlob } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useScopedQuery, useMutation, useScopedInfiniteQuery, useTask } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { usePagedSearch } from '#/shared/composables/pagination';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { useHttp } from '#/shared/session';
import { loadSchoolCandidates, matchesLabel } from '#/shared/ui/admin-candidates';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';
import { useErrorText } from '#/shared/ui/messages';

import { moderationSchemas } from '#/shared/api/schemas/moderation';

type Feedback = components['schemas']['Feedback'];
type FeedbackUpdate = components['schemas']['FeedbackUpdate'];
type UpdateReceipt = components['schemas']['UpdateFeedbackReceipt'];
const { t } = useI18n();
const http = useHttp();
const academic = useAcademicAdmin();
const contactAddress = 'feedback@stuhelper.com';
// The detail contains at most 100 replies of 20,000 UTF-8 bytes each. Go's JSON
// escaping can expand those bytes sixfold; keep a fixed budget for that contract.
const detailOptions = { maxJsonBytes: 16 * 1024 * 1024 };
const format = useFormat();
const errorText = useErrorText();
const parsePage = parseSchema<components['schemas']['FeedbackPage']>(moderationSchemas, 'FeedbackPage');
const parseMessage = parseSchema<Feedback>(moderationSchemas, 'Feedback');
const parseUpdate = parseSchema<UpdateReceipt>(moderationSchemas, 'UpdateFeedbackReceipt');
const parseReply = parseSchema<components['schemas']['FeedbackReply']>(moderationSchemas, 'FeedbackReply');

const selected = ref<Feedback>();
const states = ['new', 'processing', 'resolved', 'spam'] as const;
const state = ref<Feedback['state']>('new');
const filter = useEnumRouteQuery('state', ['', ...states] as const, '');
const assigneeScope = useEnumRouteQuery('assignee', ['all', 'unassigned', 'specific'] as const, 'all');
const assigneeFilter = shallowRef<UserMatch>();
const suspicious = useEnumRouteQuery('suspicious', ['', 'true', 'false'] as const, '');
const note = ref('');
const assignee = ref('');
const assigneeChoice = shallowRef<UserMatch>();
const relatedTask = ref('');
const relatedLabel = ref('');
const pickingTask = ref(false);
const relatedSchool = ref('');
const body = ref('');
const success = ref('');
const stateColor: Record<Feedback['state'], string> = { new: 'blue', processing: 'gold', resolved: 'green', spam: 'default' };
// A details refresh must not silently upgrade the revision of an existing draft.
const fieldsOf = (message?: Feedback) => ({
  revision: message?.revision ?? 0,
  state: message?.state ?? 'new',
  note: message?.note ?? '',
  assignee: message?.assignee ?? '',
  relatedTask: message?.related_task_id ?? '',
});
const editBase = ref(fieldsOf());
const relatedSchools = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "feedback", "FeedbackView", "relatedSchools"], signal => loadSchoolCandidates(http, 'moderation.manage', signal));
const relatedCandidates = useScopedInfiniteQuery<Task>((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "feedback", "FeedbackView", "relatedCandidates"], async (after, signal) => {
  const result = await academic.taskPage({ after, include_teacher_homepage: true, school_id: relatedSchool.value }, signal);
  return { items: result.items, next: result.next_cursor };
});

function taskLabel(task: Task) {
  const label = task.submission.reason === 'content_review'
    ? t(`page.moderation.taskKind.${task.submission.kind}`)
    : task.submission.reason;
  return `${label} · ${format.value.dateTime(task.created_at)}`;
}

function stopPickingTask() {
  pickingTask.value = false;
  relatedSchools.clear();
  relatedCandidates.clear();
}

async function startPickingTask() {
  pickingTask.value = true;
  await relatedSchools.reload();
  if (!pickingTask.value || !relatedSchools.data.value) return;
  relatedSchool.value = relatedSchools.data.value.defaultSchool;
  void relatedCandidates.reload();
}

function chooseTask(id: string) {
  const task = relatedCandidates.items.value.find(item => item.id === id);
  if (!task) return;
  relatedTask.value = id;
  relatedLabel.value = taskLabel(task);
  stopPickingTask();
}

const principalKey = (user: UserMatch) => parseAccountIdentifier(user.account).principalKey;
function chooseAssignee(user?: UserMatch) {
  assigneeChoice.value = user;
  if (user) assignee.value = principalKey(user);
}

function clearAssignee() {
  assignee.value = '';
  assigneeChoice.value = undefined;
}

function clearDetail() {
  selected.value = undefined;
  note.value = '';
  clearAssignee();
  relatedTask.value = '';
  relatedLabel.value = '';
  stopPickingTask();
  body.value = '';
  success.value = '';
  editBase.value = fieldsOf();
}

const messages = usePagedSearch(
  () => {
    const query = new URLSearchParams({ limit: '25' });
    if (filter.value) query.set('state', filter.value);
    if (suspicious.value) query.set('suspicious', suspicious.value);
    if (assigneeScope.value === 'unassigned') query.set('assignee', '');
    if (assigneeScope.value === 'specific' && assigneeFilter.value) query.set('assignee', principalKey(assigneeFilter.value));
    return query;
  },
  async (selection, after, signal) => {
    const query = new URLSearchParams(selection);
    if (after) query.set('after', after);
    const page = await http.json('/api/v1/moderation/feedback', parsePage, {
      query,
      signal,
    });
    return { items: page.items, next: page.next_cursor };
  },
  {
    key: (s, q) => [s.principalId ?? 'anon', 'actor', 'feedback', 'FeedbackView', 'messages', q.toString()],
    onDenied: clearDetail,
  },
);
function clearPrivate() {
  messages.clear();
  clearDetail();
}
const opening = useTask({ onDenied: clearPrivate });
const downloading = useTask({ onDenied: clearPrivate });
const updateWrite = useMutation({ onDenied: clearPrivate });
const replyWrite = useMutation({ onDenied: clearPrivate });

const busy = computed(
  () =>
    messages.status.value === 'loading' ||
    opening.busy.value ||
    downloading.busy.value ||
    updateWrite.busy.value ||
    replyWrite.busy.value,
);
const editingLocked = computed(() => busy.value || updateWrite.uncertain.value || replyWrite.uncertain.value);
const activeError = computed(
  () =>
    updateWrite.error.value ||
    replyWrite.error.value ||
    opening.error.value ||
    downloading.error.value ||
    messages.error.value,
);
const editDirty = computed(
  () =>
    !!selected.value &&
    (state.value !== editBase.value.state || note.value !== editBase.value.note ||
      assignee.value !== editBase.value.assignee || relatedTask.value !== editBase.value.relatedTask),
);
const dirty = computed(() => editDirty.value || !!body.value);
useLeaveGuard(() =>
  replyWrite.uncertain.value || updateWrite.uncertain.value
    ? t('page.common.leaveUncertain')
    : (dirty.value ? t('page.common.leaveUnsaved') : ''),
);

function adopt(message: Feedback) {
  selected.value = message;
  const fields = fieldsOf(message);
  state.value = fields.state;
  note.value = fields.note;
  if (assigneeChoice.value && principalKey(assigneeChoice.value) !== fields.assignee) assigneeChoice.value = undefined;
  assignee.value = fields.assignee;
  if (relatedTask.value !== fields.relatedTask) relatedLabel.value = '';
  relatedTask.value = fields.relatedTask;
  stopPickingTask();
  editBase.value = fields;
}

function reloadList() {
  success.value = '';
  updateWrite.dismiss();
  replyWrite.dismiss();
  void messages.search();
}

function readMessage(id: string) {
  return opening.run(() =>
    http.json(`/api/v1/moderation/feedback/${encodeURIComponent(id)}`, parseMessage, detailOptions),
  );
}

async function open(id: string) {
  if (busy.value || replyWrite.uncertain.value || updateWrite.uncertain.value) return;
  if (dirty.value && !window.confirm(t('page.common.leaveUnsaved'))) return;
  success.value = '';
  updateWrite.dismiss();
  replyWrite.dismiss();
  const message = await readMessage(id);
  if (message) {
    adopt(message);
    body.value = '';
  }
}

async function save(claim = false) {
  const current = selected.value;
  if (busy.value || !current || replyWrite.uncertain.value) return;
  success.value = '';
  const targetId = current.id;
  const payload: FeedbackUpdate = {
    revision: editBase.value.revision,
    state: state.value,
    note: note.value,
    ...(claim ? { claim: true } : (assignee.value.trim() === editBase.value.assignee ? {} : { assignee: assignee.value.trim() })),
    ...(relatedTask.value.trim() === editBase.value.relatedTask ? {} : { related_task_id: relatedTask.value.trim() }),
  };
  const updated = (await (updateWrite.uncertain.value
    ? updateWrite.retry()
    : updateWrite.run(
        `feedback-update:${targetId}`,
        payload,
        (value, key) =>
          http.json(`/api/v1/moderation/feedback/${encodeURIComponent(targetId)}`, parseUpdate, {
            method: 'PATCH',
            key,
            body: value,
          }),
      ))) as undefined | UpdateReceipt;
  if (!updated || updated.id !== targetId) return;
  const fresh = await readMessage(targetId);
  if (selected.value?.id !== targetId) return;
  if (fresh) adopt(fresh);
  else editBase.value = { ...editBase.value, revision: updated.revision };
  success.value = 'saved';
  await messages.reload();
}

async function send() {
  const current = selected.value;
  if (busy.value || !current || updateWrite.uncertain.value) return;
  if (!replyWrite.uncertain.value && !body.value.trim()) return;
  success.value = '';
  const targetId = current.id;
  const reply = (await (replyWrite.uncertain.value
    ? replyWrite.retry()
    : replyWrite.run(
        `feedback-reply:${targetId}:${body.value}`,
        { body: body.value },
        (value, key) =>
          http.json(`/api/v1/moderation/feedback/${encodeURIComponent(targetId)}/replies`, parseReply, {
            method: 'POST',
            key,
            body: value,
            timeout: 40_000,
          }),
      ))) as components['schemas']['FeedbackReply'] | undefined;
  if (!reply) return;
  body.value = '';
  success.value = reply.state;
  const fresh = await readMessage(targetId);
  if (!fresh) return;
  if (editDirty.value) selected.value = fresh;
  else adopt(fresh);
}

async function download(attachment: components['schemas']['FeedbackAttachment']) {
  const current = selected.value;
  if (busy.value || !current) return;
  const blob = await downloading.run(() =>
    http.blob(
      `/api/v1/moderation/feedback/${encodeURIComponent(current.id)}/attachments/${encodeURIComponent(attachment.id)}`,
      5 * 1024 * 1024,
    ),
  );
  if (blob) saveBlob(blob, attachment.name);
}

const filterOptions = computed(() => [
  { value: '', label: t('page.feedback.all') },
  ...states.map((value) => ({ value, label: t(`page.feedback.${value}`) })),
]);
const stateOptions = computed(() =>
  states.map((value) => ({ value, label: t(`page.feedback.${value}`) })),
);
const assigneeOptions = computed(() => [
  { value: 'all', label: t('page.feedback.all') },
  { value: 'unassigned', label: t('page.feedback.unassigned') },
  { value: 'specific', label: t('page.feedback.assignee') },
]);
const suspiciousOptions = computed(() => [
  { value: '', label: t('page.feedback.all') },
  { value: 'true', label: t('page.feedback.suspicious') },
  { value: 'false', label: t('page.feedback.notSuspicious') },
]);

watch([filter, assigneeScope, suspicious], () => {
  reloadList();
});

onMounted(() => {
  void messages.search();
});
</script>

<template>
  <AdminPage :title="t('page.feedback.title')" :description="t('page.feedback.description', { address: contactAddress })">
    <div class="flex flex-col gap-4" :aria-busy="busy">
      <p v-if="busy" role="status">{{ t('page.feedback.loading') }}</p>
      <Alert v-if="activeError" type="error" show-icon role="alert" :message="errorText(activeError)" />
      <Alert v-if="success" type="success" show-icon role="status" :message="t(`page.feedback.${success}`)" />
      <Card :bordered="false">
        <Form layout="inline" class="flex flex-wrap items-end gap-y-3" @submit.prevent="reloadList">
          <div class="flex flex-col gap-1">
            <span class="text-sm">{{ t('page.feedback.filter') }}</span>
            <Select
              v-model:value="filter"
              class="w-44 max-w-full"
              :aria-label="t('page.feedback.filter')"
              :disabled="busy"
              :options="filterOptions"
            />
          </div>
          <FormItem :label="t('page.feedback.assignee')" html-for="feedback-assignee-scope">
            <Select
id="feedback-assignee-scope" v-model:value="assigneeScope" class="w-44 max-w-full"
              :aria-label="t('page.feedback.assignee')" :options="assigneeOptions" :disabled="busy"
/>
          </FormItem>
          <FormItem v-if="assigneeScope === 'specific'" :label="t('page.feedback.assignee')" html-for="feedback-filter-assignee">
            <UserSearch v-model="assigneeFilter" selector input-id="feedback-filter-assignee" :label="t('page.feedback.assignee')" :disabled="editingLocked" @update:model-value="reloadList" />
          </FormItem>
          <FormItem :label="t('page.feedback.suspiciousFilter')" html-for="feedback-suspicious">
            <Select
id="feedback-suspicious" v-model:value="suspicious" class="w-44 max-w-full"
              :aria-label="t('page.feedback.suspiciousFilter')" :options="suspiciousOptions" :disabled="busy"
/>
          </FormItem>
          <FormItem>
            <Button html-type="submit" :disabled="busy">{{ t('page.feedback.refresh') }}</Button>
          </FormItem>
          <a class="text-sm underline" href="mailto:feedback@stuhelper.com">{{ contactAddress }}</a>
        </Form>
      </Card>
      <p v-if="!busy && messages.items.value.length === 0" class="text-muted-foreground">{{ t('page.feedback.empty') }}</p>
      <div class="grid min-w-0 gap-4 lg:grid-cols-2">
        <section class="min-w-0" :aria-label="t('page.feedback.title')">
          <ul class="flex flex-col gap-2">
            <li v-for="item in messages.items.value" :key="item.id">
              <button
                type="button"
                class="bg-card hover:border-primary flex w-full flex-col gap-1 rounded border p-4 text-start transition-colors disabled:opacity-60"
                :disabled="busy || replyWrite.uncertain.value || updateWrite.uncertain.value"
                @click="open(item.id)"
              >
                <strong class="break-all">{{ item.subject || t('page.feedback.noSubject') }}</strong>
                <span class="text-muted-foreground break-all text-sm">{{ item.sender }}</span>
                <span class="flex flex-wrap items-center gap-1 text-xs">
                  <Tag :color="stateColor[item.state]">{{ t(`page.feedback.${item.state}`) }}</Tag>
                  <Tag v-if="item.suspicious" color="orange">{{ t('page.feedback.suspicious') }}</Tag>
                </span>
                <time class="text-muted-foreground text-xs" :datetime="item.received_at">{{ format.dateTime(item.received_at) }}</time>
              </button>
            </li>
          </ul>
          <div v-if="messages.next.value" class="mt-3">
            <Button :loading="messages.appending.value" :disabled="busy" @click="messages.loadMore">{{ t('page.feedback.next') }}</Button>
          </div>
        </section>
        <Card v-if="selected" :bordered="false" class="min-w-0" :aria-label="t('page.feedback.details')">
          <div class="flex min-w-0 flex-col gap-4">
            <h2 class="break-all text-lg font-semibold">{{ selected.subject || t('page.feedback.noSubject') }}</h2>
            <p class="break-all">{{ t('page.feedback.sender') }}: {{ selected.sender }}</p>
            <Alert v-if="selected.suspicious" role="note" type="warning" show-icon :message="t('page.feedback.suspiciousHelp')" />
            <details>
              <summary class="cursor-pointer text-sm">{{ t('page.feedback.authentication') }}</summary>
              <pre class="whitespace-pre-wrap break-all text-sm">{{ selected.authentication_results || t('page.feedback.missing') }}</pre>
            </details>
            <p class="whitespace-pre-wrap break-words">{{ selected.body }}</p>
            <ul v-if="selected.attachments.length > 0" class="flex flex-col gap-2" :aria-label="t('page.feedback.attachments')">
              <li v-for="attachment in selected.attachments" :key="attachment.id" class="break-all">
                <Button v-if="attachment.status === 'stored'" type="link" size="small" class="p-0" :disabled="busy" @click="download(attachment)">
                  {{ attachment.name }} {{ format.bytes(attachment.size) }}
                </Button>
                <span v-else>{{ attachment.name }} {{ t('page.feedback.rejected') }}</span>
              </li>
            </ul>
            <p>{{ selected.assignee ? t('page.feedback.assigned') : t('page.feedback.unassigned') }}</p>
            <Form layout="vertical" @submit.prevent="save()">
              <FormItem :label="t('page.feedback.state')" html-for="feedback-state">
                <Select
                  id="feedback-state"
                  v-model:value="state"
                  :aria-label="t('page.feedback.state')"
                  :disabled="busy || updateWrite.uncertain.value || replyWrite.uncertain.value"
                  :options="stateOptions"
                />
              </FormItem>
              <FormItem :label="t('page.feedback.note')" html-for="feedback-note">
                <Textarea
                  id="feedback-note"
                  v-model:value="note"
                  :rows="3"
                  :maxlength="2500"
                  :disabled="busy || updateWrite.uncertain.value || replyWrite.uncertain.value"
                />
              </FormItem>
              <FormItem :label="t('page.feedback.assignee')" html-for="feedback-edit-assignee">
                <UserSearch :model-value="assigneeChoice" selector input-id="feedback-edit-assignee" :label="t('page.feedback.assignee')" :disabled="editingLocked" @update:model-value="chooseAssignee" />
              </FormItem>
              <FormItem :label="t('page.feedback.relatedTask')">
                <Space wrap>
                  <span v-if="relatedTask" class="break-words">{{ relatedLabel || t('page.feedback.linkedTask') }}</span>
                  <Button :disabled="editingLocked || pickingTask" @click="startPickingTask">{{ t('page.feedback.chooseRelatedTask') }}</Button>
                  <Button v-if="relatedTask" :disabled="editingLocked" @click="relatedTask = ''; relatedLabel = ''">{{ t('page.feedback.unlinkTask') }}</Button>
                </Space>
                <div v-if="pickingTask" class="mt-3 grid gap-2">
                  <LoadState :status="relatedSchools.status.value" :error="relatedSchools.error.value" @retry="startPickingTask">
                    <Select
                      v-if="relatedSchools.data.value && relatedSchools.data.value.items.length > 1"
                      v-model:value="relatedSchool"
                      :aria-label="t('page.common.school')"
                      :disabled="editingLocked"
                      :options="relatedSchools.data.value.items"
                      @change="relatedCandidates.reload()"
                    />
                    <LoadState retain-rows
        :status="relatedCandidates.status.value" :error="relatedCandidates.error.value" :empty="relatedCandidates.items.value.length === 0" @retry="relatedCandidates.items.value.length ? relatedCandidates.loadMore() : relatedCandidates.reload()">
                      <Select
                        id="feedback-related-task"
                        show-search
                        :aria-label="t('page.feedback.relatedTask')"
                        :disabled="editingLocked"
                        :filter-option="(value, option) => matchesLabel(String(option?.label ?? ''), value)"
                        :options="relatedCandidates.items.value.map(task => ({ label: taskLabel(task), value: task.id }))"
                        :placeholder="t('page.common.choose')"
                        @change="value => chooseTask(String(value))"
                      />
                      <Button v-if="relatedCandidates.next.value" :disabled="editingLocked" @click="relatedCandidates.loadMore()">{{ t('page.feedback.next') }}</Button>
                    </LoadState>
                  </LoadState>
                  <Button :disabled="editingLocked" @click="stopPickingTask">{{ t('page.common.cancel') }}</Button>
                </div>
              </FormItem>
              <p v-if="updateWrite.uncertain.value" role="status" class="mb-2 text-sm">{{ t('page.feedback.retryPending') }}</p>
              <Space wrap>
                <Button type="primary" html-type="submit" :loading="updateWrite.busy.value" :disabled="busy || replyWrite.uncertain.value">
                  {{ t(updateWrite.uncertain.value ? 'page.feedback.retry' : 'page.feedback.save') }}
                </Button>
                <Button v-if="!selected.assignee && !assignee.trim()" :disabled="busy || updateWrite.uncertain.value || replyWrite.uncertain.value" @click="save(true)">
                  {{ t('page.feedback.claim') }}
                </Button>
                <Button v-if="assignee" :disabled="editingLocked" @click="clearAssignee">
                  {{ t('page.feedback.unassign') }}
                </Button>
              </Space>
            </Form>
            <h3 class="font-semibold">{{ t('page.feedback.replies') }}</h3>
            <article v-for="reply in selected.replies" :key="reply.id" class="rounded border p-3">
              <p class="text-muted-foreground text-xs">{{ t(`page.feedback.${reply.state}`) }} · {{ format.dateTime(reply.created_at) }}</p>
              <p class="whitespace-pre-wrap break-words">{{ reply.body }}</p>
            </article>
            <Form layout="vertical" @submit.prevent="send">
              <FormItem :label="t('page.feedback.reply')" required html-for="feedback-reply">
                <Textarea
                  id="feedback-reply"
                  v-model:value="body"
                  :rows="5"
                  :maxlength="5000"
                  required
                  :disabled="busy || replyWrite.uncertain.value || updateWrite.uncertain.value"
                />
              </FormItem>
              <p class="text-muted-foreground mb-2 text-sm">{{ t('page.feedback.replyHelp', { address: contactAddress }) }}</p>
              <p v-if="replyWrite.uncertain.value" role="status" class="mb-2 text-sm">{{ t('page.feedback.retryPending') }}</p>
              <Button
                type="primary"
                html-type="submit"
                :loading="replyWrite.busy.value"
                :disabled="busy || updateWrite.uncertain.value || (!replyWrite.uncertain.value && !body.trim())"
              >
                {{ t(replyWrite.uncertain.value ? 'page.feedback.retry' : 'page.feedback.send') }}
              </Button>
            </Form>
          </div>
        </Card>
      </div>
    </div>
  </AdminPage>
</template>
