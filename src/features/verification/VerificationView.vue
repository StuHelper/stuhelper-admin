<script setup lang="ts">
import type {
  Application,
  Credential,
  RemovalRequest,
  Schemas,
  School,
  StudentProfile,
  Suggestion,
} from './api';

import type { UserMatch } from '#/features/information-query/api';
import type { ReadRequest } from '#/shared/composables/async';

import {
  computed,
  getCurrentInstance,
  inject,
  ref,
  shallowRef,
  useTemplateRef,
  watch,
} from 'vue';

import { useI18n } from 'vue-i18n';

import {
  Alert,
  Button,
  Card,
  Descriptions,
  DescriptionsItem,
  Form,
  FormItem,
  Result,
  Select,
  Space,
  Table,
  TabPane,
  Tabs,
  Tag,
} from 'ant-design-vue';

import UserSearch from '#/features/information-query/UserSearch.vue';
import { ApiError, errorCode, isDeniedCode } from '#/shared/api/errors';
import { useMutation, useScopedQuery, useTask } from '#/shared/composables/async';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { applicationStates, useVerificationLists, type Tab } from './verificationLists';
import { sessionKey } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stateColor } from '#/shared/ui/state-color';
import { safeExternalUrl } from '#/shared/url';

import { schoolDataSchoolId, useVerification } from './api';
import AttemptPolicyCard from './AttemptPolicyCard.vue';
import ExternalIdentityPolicyCard from './ExternalIdentityPolicyCard.vue';
import { useApplicationReview } from './applicationReview';
import ApplicationReviewDrawer from './ApplicationReviewDrawer.vue';
import SchoolConfigurationForm from './SchoolConfigurationForm.vue';
import SchoolDataAuthorization from './SchoolDataAuthorization.vue';
import SchoolSelect from './SchoolSelect.vue';

/**
 * Student verification administration per school: manual material review,
 * revocation and deletion requests, credential management, school
 * configuration, background jobs and school suggestions. Every request is
 * authorized by the server; full identity fields need their own permission.
 */
const { t, te } = useI18n();
const format = useFormat();
const errorText = useErrorText();
const api = useVerification();
const session = getCurrentInstance()
  ? inject(sessionKey, undefined)
  : undefined;
const write = useMutation();

const tab = useEnumRouteQuery<Tab>(
  'tab',
  ['reviews', 'requests', 'credentials', 'configuration', 'jobs', 'suggestions'] as const,
  'reviews',
);
const stateFilter = useEnumRouteQuery<'' | Application['state']>(
  'state',
  ['', ...applicationStates] as const,
  '',
);
const schoolDirectory = useScopedQuery(
  (scope) => [scope.principalId ?? 'anon', scope.schoolId ?? 'global', 'verification', 'schools'],
  async (signal) => {
    await api.consoleAccess(signal);
    const page = await api.list('School', '/api/v1/verification/schools', { limit: 100, signal });
    return page.items;
  },
  { immediate: true },
);
const accessError = schoolDirectory.error;
const access = computed(() => {
  if (accessError.value) return isDeniedCode(accessError.value) ? 'denied' : 'error';
  return schoolDirectory.data.value ? 'allowed' : 'checking';
});
const schools = ref<School[]>([]);
const schoolId = ref('');
const autoNext = ref(true);
const readTask = useTask({ onDenied: deniedList });
const profileRead = useTask({
  onDenied: (cause) => {
    if (cause.status === 403 && cause.code !== 'unauthenticated') studentProfile.value = undefined;
    else deniedList(cause);
  },
});
const busy = computed(() => readTask.busy.value || profileRead.busy.value);
const error = ref('');
const notice = ref('');
const {
  applications, removals, jobs, suggestions, schoolConfig, currentPaged,
  credentialOptions, credentialUser,
} = useVerificationLists(api, tab, schoolId, schools, deniedList);
const { reviewing, manual, pictures, expiry, loadReviewTarget, clearReview, decisionBody } = useApplicationReview(api);
const credential = shallowRef<Credential>();
const studentProfile = shallowRef<StudentProfile>();
let pendingApply: ((result: unknown) => Promise<void> | void) | undefined;

const activeError = computed(() => error.value || (tab.value === 'credentials' ? credentialOptions.error.value : '') || (tab.value === 'configuration' ? schoolConfig.error.value : currentPaged.value?.error.value));
const faceIDPolicyBusy = ref(false);
const faceIDPolicy = useTemplateRef<InstanceType<typeof ExternalIdentityPolicyCard>>('faceIDPolicy');
const locked = computed(
  () => busy.value || schoolConfig.status.value === 'loading' || currentPaged.value?.status.value === 'loading' || write.busy.value || write.uncertain.value || faceIDPolicyBusy.value,
);
const dirty = computed(() => Boolean(reviewing.value && expiry.value));
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || locked.value ? t('page.common.leaveUnsaved') : '';
});

function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}

const visibleApplications = computed(() =>
  stateFilter.value ? applications.items.value.filter((item) => item.state === stateFilter.value) : applications.items.value,
);
const stateOptions = computed(() => [
  { value: '', label: t('page.common.all') },
  ...applicationStates.map((value) => ({ value, label: label(`page.verification.states.${value}`) })),
]);

function deniedList(cause: ApiError) {
  clearSensitive();
  error.value = errorCode(cause);
}

function clearSensitive() {
  readTask.clear();
  profileRead.clear();
  applications.clear();
  removals.clear();
  jobs.clear();
  suggestions.clear();
  schoolConfig.clear();
  notice.value = '';
  credentialUser.value = undefined;
  credentialOptions.clear();
  credential.value = undefined;
  studentProfile.value = undefined;
  clearReview();
}

watch(
  () => session?.session.value?.profile.id,
  (id, previous) => {
    if (previous && id !== previous) clearSensitive();
  },
  { flush: 'sync' },
);

async function readAction(
  work: (request: ReadRequest) => Promise<void>,
  keepCredentialOn403 = false,
) {
  if (locked.value) return;
  error.value = '';
  notice.value = '';
  write.dismiss();
  const task = keepCredentialOn403 ? profileRead : readTask;
  await task.run(work);
  if (task.error.value) error.value = task.error.value;
}

async function runWrite<B, R>(
  signature: string,
  body: B,
  send: (frozen: B, key: string) => Promise<R>,
  apply: (result: R) => Promise<void> | void,
) {
  if (locked.value) return;
  error.value = '';
  notice.value = '';
  pendingApply = (result) => apply(result as R);
  const result = await write.run(signature, body, send);
  if (result !== undefined) {
    pendingApply = undefined;
    await apply(result);
    return;
  }
  if (!write.uncertain.value) {
    pendingApply = undefined;
    if (isDeniedCode(write.error.value)) {
      const deniedErr = write.error.value;
      clearSensitive();
      write.dismiss();
      error.value = deniedErr;
    }
  }
}

async function retryWrite() {
  const result = await write.retry();
  if (result !== undefined) {
    const apply = pendingApply;
    pendingApply = undefined;
    await apply?.(result);
    return;
  }
  if (!write.uncertain.value) {
    pendingApply = undefined;
    if (isDeniedCode(write.error.value)) {
      const deniedErr = write.error.value;
      clearSensitive();
      write.dismiss();
      error.value = deniedErr;
    }
  }
}

async function load(append = false) {
  if (write.uncertain.value || write.busy.value) return;
  error.value = '';
  notice.value = '';
  write.dismiss();
  if (!append) {
    clearReview();
  }
  if (tab.value === 'configuration') {
    await schoolConfig.reload();
  } else {
    const page = currentPaged.value;
    await (append ? page?.loadMore() : page?.reload());
  }
}

async function downloadMaterial(id: string, size?: number) {
  const application = reviewing.value;
  if (application) await readAction(({ signal }) => api.downloadMaterial(application.id, id, size, signal));
}
function neighbour(step: number) {
  const rows = visibleApplications.value;
  const index = rows.findIndex((item) => item.id === reviewing.value?.id);
  return index === -1 ? undefined : rows[index + step];
}
async function moveReview(step: number) {
  const target = neighbour(step);
  if (!target || locked.value) return;
  if (dirty.value && !window.confirm(t('page.common.leaveUnsaved'))) return;
  await openReview(target);
}
async function openReview(row: Application) {
  await readAction(request => loadReviewTarget(row, request));
}
function closeReview() {
  if (locked.value || (dirty.value && !window.confirm(t('page.common.leaveUnsaved')))) return;
  write.dismiss();
  clearReview();
}

async function review(decision: Schemas['ReviewInput']['decision']) {
  const row = reviewing.value;
  if (!row) return;
  const following = neighbour(1);
  const body = decisionBody(decision);
  if (!body) return;
  await runWrite(
    `review:${row.id}:${row.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'Application',
        `/api/v1/admin/verification/applications/${encodeURIComponent(row.id)}/review`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    async () => {
      applications.items.value = applications.items.value.filter(
        (item) => item.id !== row.id,
      );
      clearReview();
      notice.value = t('page.common.saved');
      if (!autoNext.value) return;
      await readTask.run(async (request) => {
        let next = following;
        if (!next && applications.next.value) {
          await applications.loadMore();
          if (applications.status.value !== 'ready') return;
          next = visibleApplications.value.find((item) => item.id !== row.id && item.state === 'pending_review')
            ?? visibleApplications.value.find((item) => item.id !== row.id);
        }
        if (next && request.isCurrent()) await loadReviewTarget(next, request);
      });
      if (readTask.error.value) error.value = readTask.error.value;
    },
  );
}

async function decideRemoval(row: RemovalRequest, approve: boolean) {
  if (approve && !window.confirm([t('page.verification.approve'), label(`page.verification.removalKind.${row.kind}`), row.id].join('\n'))) return;
  const body: Schemas['DecisionInput'] = {
    approve,
    revision: row.revision,
  };
  await runWrite(
    `removal:${row.id}:${row.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'RemovalRequest',
        `/api/v1/admin/verification/requests/${encodeURIComponent(row.id)}/review`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    () => {
      removals.items.value = removals.items.value.filter((item) => item.id !== row.id);
      notice.value = t('page.common.saved');
    },
  );
}

async function decideSuggestion(row: Suggestion, approve: boolean) {
  const body: Schemas['DecisionInput'] = {
    approve,
    revision: row.revision,
  };
  await runWrite(
    `suggestion:${row.id}:${row.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'Suggestion',
        `/api/v1/admin/verification/suggestions/${encodeURIComponent(row.id)}/review`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    (saved) => {
      suggestions.items.value = suggestions.items.value.map((item) =>
        item.id === saved.id ? saved : item,
      );
      notice.value = t('page.common.saved');
    },
  );
}

async function saveConfig(body: School) {
  if (body.id !== schoolId.value || schoolConfig.data.value?.revision !== body.revision) return;
  await runWrite(
    `school:${body.id}:${body.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'School',
        `/api/v1/admin/verification/schools/${encodeURIComponent(frozen.id)}`,
        frozen,
        'PUT',
        undefined,
        key,
      ),
    (saved) => {
      if (saved.id !== schoolId.value) return;
      schoolConfig.data.value = saved;
      notice.value = t('page.common.saved');
    },
  );
}

async function openCredential(row: Credential) {
  await readAction(async ({ signal, isCurrent }) => {
    credential.value = undefined;
    studentProfile.value = undefined;
    const found = await api.get('Credential', `/api/v1/admin/verification/credentials/${encodeURIComponent(row.id)}`, signal);
    if (!isCurrent()) return;
    credential.value = found;
  });
}

function selectCredentialUser(user: undefined | UserMatch) {
  readTask.clear();
  credentialOptions.clear();
  credential.value = undefined;
  profileRead.clear();
  studentProfile.value = undefined;
  credentialUser.value = user;
  if (user) void lookupCredentials(user);
}

async function lookupCredentials(user: UserMatch) {
  await credentialOptions.reload();
  if (credentialUser.value !== user) return;
  const [only] = credentialOptions.items.value;
  if (only && credentialOptions.items.value.length === 1 && !credentialOptions.next.value) await openCredential(only);
}

async function manageCredential(kind: 'graduate' | 'revoke') {
  const current = credential.value;
  if (!current) return;
  if (!window.confirm([t(`page.verification.${kind}`), current.school_id, current.student_display, current.id].join('\n'))) return;
  const body: Schemas['CredentialActionInput'] = {
    revision: current.revision,
  };
  await runWrite(
    `credential:${current.id}:${kind}:${current.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'Credential',
        `/api/v1/admin/verification/credentials/${encodeURIComponent(current.id)}/${kind}`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    (updated) => {
      credential.value = updated;
      notice.value = t('page.common.saved');
    },
  );
}

// School data rechecks use the stored school account, so each one asks before it starts.
// The server only schedules them; its worker rechecks two at a time.
async function scheduleSchoolDataRecheck(scope: 'all' | 'credential') {
  const current = credential.value;
  if (scope === 'credential' && !current) return;
  const message = scope === 'all' ? t('page.verification.schoolData.confirmAll') : t('page.verification.schoolData.confirmOne', { student: current?.student_display ?? '' });
  if (!window.confirm(message)) return;
  const body: Schemas['SchoolDataRecheckRequest'] = scope === 'credential' && current ? { credential_id: current.id } : {};
  await runWrite(
    `school-data-recheck:${scope}:${body.credential_id ?? ''}`,
    body,
    (frozen, key) => api.write('SchoolDataRecheckReceipt', '/api/v1/admin/verification/school-data/recheck', frozen, 'POST', undefined, key),
    (receipt) => {
      notice.value = t('page.verification.schoolData.scheduled', { count: receipt.scheduled });
    },
  );
}

// The provider authorizes cancellation against BUAA's school configuration.
const canCancelPending = computed(() => schoolId.value === schoolDataSchoolId
  && schoolConfig.status.value === 'ready'
  && schoolConfig.data.value?.id === schoolId.value
  && schoolConfig.data.value.revision > 0);

async function cancelPendingRechecks() {
  if (!canCancelPending.value) return;
  await runWrite(
    'school-data.recheck-cancel',
    {},
    (_, key) => api.write('SchoolDataRecheckReceipt', '/api/v1/admin/verification/school-data/recheck/cancel', undefined, 'POST', undefined, key),
    ({ scheduled }) => {
      notice.value = t('page.verification.cancelPending.result', { count: format.value.number(scheduled) });
    },
  );
}

// Full identity, document and raw fields each need their own permission on the server.
async function showProfile(mode: 'basic' | 'document' | 'full' | 'raw') {
  const current = credential.value;
  if (!current) return;
  await readAction(async ({ signal, isCurrent }) => {
    studentProfile.value = undefined;
    const full = mode === 'full' || mode === 'raw';
    const document = mode === 'document' || mode === 'raw';
    const found = await api.get(
      'StudentProfile',
      `/api/v1/admin/verification/credentials/${encodeURIComponent(current.id)}/profile?full=${full}&document=${document}&raw=${mode === 'raw'}`, signal,
    );
    if (isCurrent()) studentProfile.value = found;
  }, true);
}

function profileValue(value: unknown, field: string) {
  if (value === null || value === undefined || value === '')
    return t('page.common.notProvided');
  if (
    field === 'identity_valid_until' &&
    typeof value === 'string' &&
    Number.isFinite(Date.parse(value))
  ) {
    return format.value.dateTime(value);
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

watch(schoolId, () => {
  clearSensitive();
  if (write.uncertain.value) return;
  removals.clear();
  jobs.clear();
  if (tab.value === 'credentials') selectCredentialUser(undefined);
  if (access.value === 'allowed' && schoolId.value) void load();
});
watch(tab, () => {
  if (write.uncertain.value) return;
  readTask.clear();
  profileRead.clear();
  if (schoolId.value) void load();
});

watch(schoolDirectory.data, (items) => {
  schools.value = items ?? [];
  schoolId.value = schools.value[0]?.id ?? '';
}, { immediate: true });

const applicationColumns = computed(() => [
  { key: 'method', title: t('page.verification.method') },
  { key: 'study', title: t('page.verification.study') },
  { key: 'state', title: t('page.common.status') },
  { key: 'updated', title: t('page.common.updatedAt') },
  { key: 'action', title: t('page.common.operation') },
]);
const jobColumns = computed(() => [
  { key: 'kind', title: t('page.verification.jobKind') },
  { key: 'state', title: t('page.common.status') },
  {
    dataIndex: 'attempts',
    key: 'attempts',
    title: t('page.verification.attempts'),
  },
  { key: 'code', title: t('page.verification.resultCode') },
]);
// Ant Design Vue types table rows as Record<string, any>; each row comes from this page's typed data source.
function chooseSchool(school: School) {
  if (locked.value) return;
  if (school.id !== schoolId.value && faceIDPolicy.value?.changed &&
    !window.confirm(t('page.common.leaveUnsaved'))) return;
  schools.value = [
    ...new Map([...schools.value, school].map((item) => [item.id, item])).values(),
  ];
  schoolId.value = school.id;
}
</script>

<template>
  <AdminPage
    :title="t('page.verification.title')"
    :description="t('page.verification.intro')"
  >
    <Card v-if="access === 'checking'" :bordered="false" :loading="true" />
    <Result
      v-else-if="access !== 'allowed'"
      :status="access === 'denied' ? '403' : 'warning'"
      :title="
        t(
          access === 'denied'
            ? 'page.verification.noAccess'
            : 'page.errors.unavailable',
        )
      "
      :sub-title="errorText(accessError)"
    >
      <template v-if="access === 'error'" #extra>
        <Button type="primary" @click="schoolDirectory.reload">
          {{ t('page.common.retry') }}
        </Button>
      </template>
    </Result>
    <div v-else class="flex flex-col gap-4">
      <Card :bordered="false">
        <Form layout="inline">
          <FormItem
            :label="t('page.common.school')"
            html-for="verification-school"
          >
            <SchoolSelect
              input-id="verification-school"
              :model-value="schoolId"
              :schools="schools"
              class="w-64 max-w-full"
              :disabled="locked"
              @select="chooseSchool"
            />
          </FormItem>
        </Form>
      </Card>
      <MutationAlert
        v-if="!reviewing"
        :busy="write.busy.value"
        :error="write.error.value"
        :uncertain="write.uncertain.value"
        :success="notice"
        @retry="retryWrite"
      />
      <Alert
        v-if="activeError && !reviewing"
        type="error"
        show-icon
        role="alert"
        :message="errorText(activeError)"
      />
      <Card :bordered="false">
        <Tabs v-model:active-key="tab">
          <TabPane
            key="reviews"
            :tab="t('page.verification.tabs.reviews')"
            :disabled="locked"
          >
            <Form layout="inline" class="mb-4 flex flex-wrap gap-y-2">
              <FormItem :label="t('page.common.status')" html-for="verification-state-filter">
                <Select id="verification-state-filter" v-model:value="stateFilter" class="w-44 max-w-full" :disabled="locked" :options="stateOptions" />
              </FormItem>
              <FormItem>
                <Button :disabled="locked || !schoolId" @click="load()">{{ t('page.common.refresh') }}</Button>
              </FormItem>
            </Form>
            <Table
              :columns="applicationColumns"
              :data-source="visibleApplications"
              :pagination="false"
              row-key="id"
              size="middle"
              :loading="applications.status.value === 'loading' && !applications.appending.value"
              :scroll="{ x: 640 }"
              :locale="{ emptyText: t('page.verification.noApplications') }"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'method'">
                  {{ label(`page.verification.methods.${record.method}`) }}
                </template>
                <template v-else-if="column.key === 'study'">
                  {{ label(`page.verification.stages.${record.stage}`) }} ·
                  {{ label(`page.verification.kinds.${record.kind}`) }}
                </template>
                <template v-else-if="column.key === 'state'">
                  <Tag :color="stateColor(record.state)">{{ label(`page.verification.states.${record.state}`) }}</Tag>
                </template>
                <template v-else-if="column.key === 'updated'">
                  {{ format.dateTime(record.updated_at) }}
                </template>
                <template v-else-if="column.key === 'action'">
                  <Button
                    type="link"
                    size="small"
                    :disabled="locked"
                    @click="openReview(record as Application)"
                  >
                    {{ t('page.verification.review') }}
                  </Button>
                </template>
              </template>
            </Table>
          </TabPane>
          <TabPane
            key="requests"
            :tab="t('page.verification.tabs.requests')"
            :disabled="locked"
          >
            <p
              v-if="removals.items.value.length === 0 && !busy"
              class="text-muted-foreground"
            >
              {{ t('page.verification.noRequests') }}
            </p>
            <Card
              v-for="row in removals.items.value"
              :key="row.id"
              size="small"
              class="mb-3"
              :title="label(`page.verification.removalKind.${row.kind}`)"
            >
              <p class="whitespace-pre-wrap">{{ row.reason }}</p>
              <p class="text-muted-foreground text-xs">{{ format.dateTime(row.created_at) }}</p>
              <Space>
                <Button
                  type="primary"
                  :disabled="locked"
                  @click="decideRemoval(row, true)"
                >
                  {{ t('page.verification.approve') }}
                </Button>
                <Button
                  danger
                  :disabled="locked"
                  @click="decideRemoval(row, false)"
                >
                  {{ t('page.verification.reject') }}
                </Button>
              </Space>
            </Card>
          </TabPane>
          <TabPane
            key="credentials"
            :tab="t('page.verification.tabs.credentials')"
            :disabled="locked"
          >
            <UserSearch
              class="mb-4 max-w-2xl"
              selector
              input-id="verificationview-field-3"
              :model-value="credentialUser"
              :disabled="locked"
              @update:model-value="selectCredentialUser"
            />
            <p v-if="credentialOptions.status.value === 'loading'" role="status">{{ t('page.common.loading') }}</p>
            <p v-if="credentialOptions.status.value === 'ready' && credentialOptions.items.value.length === 0" class="text-muted-foreground">{{ t('page.common.empty') }}</p>
            <ul v-if="credentialOptions.items.value.length > 1 || credentialOptions.next.value" class="mb-4 flex flex-col items-start gap-2">
              <li v-for="row in credentialOptions.items.value" :key="row.id">
                <Button :disabled="locked" @click="openCredential(row)">
                  {{ row.student_display }} · {{ label(`page.verification.stages.${row.stage}`) }} · {{ label(`page.verification.states.${row.state}`) }} · {{ format.dateTime(row.verified_at) }}
                </Button>
              </li>
            </ul>
            <Button v-if="credentialOptions.next.value" class="mb-4" :disabled="locked || credentialOptions.appending.value" @click="credentialOptions.loadMore()">
              {{ t('page.common.loadMore') }}
            </Button>
            <template v-if="credential">
              <Descriptions
                :column="{ xs: 1, sm: 2 }"
                size="small"
                bordered
                class="mb-4"
              >
                <DescriptionsItem :label="t('page.verification.student')">
                  {{ credential.student_display }}
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.common.status')">
                  <Tag :color="stateColor(credential.state)">{{ label(`page.verification.states.${credential.state}`) }}</Tag>
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.verification.study')">
                  {{ label(`page.verification.stages.${credential.stage}`) }} ·
                  {{ label(`page.verification.kinds.${credential.kind}`) }}
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.verification.method')">
                  {{ label(`page.verification.methods.${credential.method}`) }}
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.verification.verifiedAt')">
                  {{ format.dateTime(credential.verified_at) }}
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.verification.expiresAt')">
                  {{
                    credential.expires_at
                      ? format.dateTime(credential.expires_at)
                      : t('page.verification.permanent')
                  }}
                </DescriptionsItem>
              </Descriptions>
              <Space class="mb-4" wrap>
                <Button :disabled="locked" @click="showProfile('basic')">
                  {{ t('page.verification.profileBasic') }}
                </Button>
                <Button :disabled="locked" @click="showProfile('full')">
                  {{ t('page.verification.profileFull') }}
                </Button>
                <Button :disabled="locked" @click="showProfile('document')">
                  {{ t('page.verification.profileDocument') }}
                </Button>
                <Button :disabled="locked" @click="showProfile('raw')">
                  {{ t('page.verification.profileRaw') }}
                </Button>
              </Space>
              <Card
                v-if="studentProfile"
                size="small"
                class="mb-4"
                :title="t('page.verification.profileTitle')"
              >
                <p class="text-muted-foreground mb-2 text-sm">
                  {{
                    label(
                      `page.verification.profileStatus.${studentProfile.data_status}`,
                    )
                  }}
                  <template v-if="studentProfile.collected_at">
                    · {{ format.dateTime(studentProfile.collected_at) }}
                  </template>
                </p>
                <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
                  <DescriptionsItem
                    v-for="(value, field) in studentProfile.fields"
                    :key="field"
                    :label="label(`page.verification.profileFields.${String(field)}`)"
                  >
                    {{ profileValue(value, String(field)) }}
                    <span
                      v-if="studentProfile.field_sources[field]"
                      class="text-muted-foreground ms-1 text-xs"
                    >
                      ·
                      {{
                        label(
                          `page.verification.profileSources.${studentProfile.field_sources[field] ?? ''}`,
                        )
                      }}
                    </span>
                  </DescriptionsItem>
                </Descriptions>
                <pre
                  v-if="studentProfile.raw_data"
                  class="bg-muted mt-3 max-h-80 overflow-auto rounded p-3 text-xs"
                >{{ studentProfile.raw_data }}</pre>
              </Card>
              <SchoolDataAuthorization
                v-if="credential.school_id === schoolDataSchoolId"
                :credential-id="credential.id"
              />
              <Space wrap>
                <Button
                  v-if="credential.school_id === schoolDataSchoolId"
                  :disabled="locked || credential.state !== 'active'"
                  @click="scheduleSchoolDataRecheck('credential')"
                >
                  {{ t('page.verification.schoolData.recheckOne') }}
                </Button>
                <Button
                  :disabled="locked || credential.state !== 'active'"
                  @click="manageCredential('graduate')"
                >
                  {{ t('page.verification.graduate') }}
                </Button>
                <Button
                  danger
                  :disabled="
                    locked || credential.state !== 'active'
                  "
                  @click="manageCredential('revoke')"
                >
                  {{ t('page.verification.revoke') }}
                </Button>
              </Space>
            </template>
          </TabPane>
          <TabPane
            key="configuration"
            :tab="t('page.verification.tabs.configuration')"
            :disabled="locked"
          >
            <AttemptPolicyCard :key="session?.session.value?.profile.id" :active="tab === 'configuration'" />
            <ExternalIdentityPolicyCard
              :key="`${session?.session.value?.profile.id}:market`"
              :active="tab === 'configuration'"
            />
            <ExternalIdentityPolicyCard
              v-if="schoolId"
              :key="`${session?.session.value?.profile.id}:faceid:${schoolId}`"
              ref="faceIDPolicy"
              :active="tab === 'configuration'"
              :school="schoolId"
              @locked-change="faceIDPolicyBusy = $event"
            />
            <SchoolConfigurationForm
              v-if="schoolConfig.data.value && schoolConfig.data.value.id === schoolId"
              :key="`${schoolId}:${schoolConfig.data.value.revision}`"
              :school="schoolConfig.data.value"
              :locked="locked"
              :saving="write.busy.value"
              :can-cancel-pending="canCancelPending"
              @save="saveConfig"
              @recheck="scheduleSchoolDataRecheck('all')"
              @cancel="cancelPendingRechecks"
            />
          </TabPane>
          <TabPane
            key="jobs"
            :tab="t('page.verification.tabs.jobs')"
            :disabled="locked"
          >
            <Table
              :columns="jobColumns"
              :data-source="jobs.items.value"
              :pagination="false"
              row-key="id"
              size="middle"
              :loading="jobs.status.value === 'loading' && !jobs.appending.value"
              :scroll="{ x: 560 }"
              :locale="{ emptyText: t('page.common.empty') }"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'kind'">
                  {{ label(`page.verification.jobKinds.${record.kind}`) }}
                </template>
                <template v-else-if="column.key === 'state'">
                  <Tag :color="record.state === 'failed' ? 'red' : 'default'">
                    {{ label(`page.verification.jobStates.${record.state}`) }}
                  </Tag>
                </template>
                <template v-else-if="column.key === 'code'">
                  <span class="font-mono text-xs">{{ record.code }}</span>
                </template>
</template>
            </Table>
          </TabPane>
          <TabPane
            key="suggestions"
            :tab="t('page.verification.tabs.suggestions')"
            :disabled="locked"
          >
            <p
              v-if="suggestions.items.value.length === 0 && !busy"
              class="text-muted-foreground"
            >
              {{ t('page.common.empty') }}
            </p>
            <Card
              v-for="row in suggestions.items.value"
              :key="row.id"
              size="small"
              class="mb-3"
              :title="row.name"
            >
              <a
                v-if="safeExternalUrl(row.website)"
                :href="safeExternalUrl(row.website)"
                target="_blank"
                rel="noopener noreferrer"
                class="break-all"
              >
                {{ row.website }}
              </a>
              <span v-else class="break-all">{{ row.website }}</span>
              <p class="mt-2">
                <Tag :color="stateColor(row.state)">{{ label(`page.verification.states.${row.state}`) }}</Tag>
                <span v-if="row.note" class="ms-2 text-sm">{{ row.note }}</span>
              </p>
              <template v-if="row.state === 'pending'">
                <Space>
                  <Button
                    type="primary"
                    :disabled="locked"
                    @click="decideSuggestion(row, true)"
                  >
                    {{ t('page.verification.approve') }}
                  </Button>
                  <Button
                    danger
                    :disabled="locked"
                    @click="decideSuggestion(row, false)"
                  >
                    {{ t('page.verification.reject') }}
                  </Button>
                </Space>
              </template>
            </Card>
          </TabPane>
        </Tabs>
        <div class="mt-4 flex justify-center">
          <Button v-if="currentPaged?.next.value" :disabled="locked" @click="load(true)">
            {{ t('page.common.loadMore') }}
          </Button>
        </div>
      </Card>
    </div>

    <ApplicationReviewDrawer
      v-model:auto-next="autoNext"
      v-model:expiry="expiry"
      :reviewing="reviewing"
      :manual="manual"
      :pictures="pictures"
      :previous="!!neighbour(-1)"
      :next="!!neighbour(1)"
      :locked="locked"
      :busy="busy"
      :saving="write.busy.value"
      :write-error="write.error.value"
      :uncertain="write.uncertain.value"
      :active-error="activeError"
      @close="closeReview"
      @move="moveReview"
      @review="review"
      @download="downloadMaterial"
      @retry="retryWrite"
    />
  </AdminPage>
</template>
