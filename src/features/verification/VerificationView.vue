<script setup lang="ts">
import type {
  Application,
  Credential,
  Schemas,
  School,
  StudentProfile,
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
  Form,
  FormItem,
  Result,
  TabPane,
  Tabs,
} from 'ant-design-vue';

import UserSearch from '#/features/information-query/UserSearch.vue';
import { ApiError, errorCode } from '#/shared/api/errors';
import { useTask } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { applicationStates, useVerificationLists, type Tab } from './verificationLists';
import { sessionKey } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import VerificationJobs from './VerificationJobs.vue';
import StudentReviewQueue from './StudentReviewQueue.vue';
import SchoolSuggestions from './SchoolSuggestions.vue';
import RemovalQueue from './RemovalQueue.vue';

import { schoolDataSchoolId, useVerification } from './api';
import AttemptPolicyCard from './AttemptPolicyCard.vue';
import ExternalIdentityPolicyCard from './ExternalIdentityPolicyCard.vue';
import { useApplicationReview } from './applicationReview';
import ApplicationReviewDrawer from './ApplicationReviewDrawer.vue';
import SchoolConfigurationForm from './SchoolConfigurationForm.vue';
import StudentCredential from './StudentCredential.vue';
import SchoolSelect from './SchoolSelect.vue';
import { useVerificationSchool } from './verificationSchool';
import { useReviewNavigation } from './reviewNavigation';
import { useVerificationWrite } from './verificationWrite';

/**
 * Student verification administration per school: manual material review,
 * revocation and deletion requests, credential management, school
 * configuration, background jobs and school suggestions. Every request is
 * authorized by the server; full identity fields need their own permission.
 */
const { t, te } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const errorText = useErrorText();
const api = useVerification();
const session = getCurrentInstance()
  ? inject(sessionKey, undefined)
  : undefined;
const { schoolDirectory, access, accessError, schools, schoolId, selectSchool } = useVerificationSchool(api);
const { write, runWrite, retryWrite, error, notice } = useVerificationWrite(() => locked.value, clearSensitive);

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
const readTask = useTask({ onDenied: deniedList });
const profileRead = useTask({
  onDenied: (cause) => {
    if (cause.status === 403 && cause.code !== 'unauthenticated') studentProfile.value = undefined;
    else deniedList(cause);
  },
});
const busy = computed(() => readTask.busy.value || profileRead.busy.value);
const {
  applications, removals, jobs, suggestions, schoolConfig, currentPaged,
  credentialOptions, credentialUser,
} = useVerificationLists(api, tab, schoolId, schools, deniedList);
const { reviewing, manual, pictures, expiry, loadReviewTarget, clearReview, decisionBody } = useApplicationReview(api);
const credential = shallowRef<Credential>();
const studentProfile = shallowRef<StudentProfile>();

const activeError = computed(() => error.value || (tab.value === 'credentials' ? credentialOptions.error.value : '') || (tab.value === 'configuration' ? schoolConfig.error.value : currentPaged.value?.error.value));
const faceIDPolicyBusy = ref(false);
const faceIDPolicy = useTemplateRef<InstanceType<typeof ExternalIdentityPolicyCard>>('faceIDPolicy');
const locked = computed<boolean>(
  () => busy.value || schoolConfig.status.value === 'loading' || currentPaged.value?.status.value === 'loading' || write.busy.value || write.uncertain.value || faceIDPolicyBusy.value,
);
const dirty = computed(() => Boolean(reviewing.value && expiry.value));
const visibleApplications = computed(() =>
  stateFilter.value ? applications.items.value.filter((item) => item.state === stateFilter.value) : applications.items.value,
);
const { autoNext, neighbour, moveReview, finishReview } = useReviewNavigation(
  applications, visibleApplications, reviewing, readTask, loadReviewTarget, clearReview, dirty, locked, error,
);
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || locked.value ? t('page.common.leaveUnsaved') : '';
});

function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}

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
async function openReview(row: Application) {
  await readAction(request => loadReviewTarget(row, request));
}
async function closeReview() {
  if (locked.value || (dirty.value && !(await confirm(t('page.common.leaveUnsaved'))))) return;
  write.dismiss();
  clearReview();
}

async function review(decision: Schemas['ReviewInput']['decision']) {
  const row = reviewing.value;
  if (!row) return;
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
      notice.value = t('page.common.saved');
      await finishReview(row);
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
  error.value = '';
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
  if (credentialUser.value !== user || credentialOptions.error.value) return;
  const [only] = credentialOptions.items.value;
  if (only && credentialOptions.items.value.length === 1 && !credentialOptions.next.value) await openCredential(only);
}

async function manageCredential(kind: 'graduate' | 'revoke') {
  const current = credential.value;
  if (!current || locked.value || current.state !== 'active') return;
  if (!(await confirm([t(`page.verification.${kind}`), t('page.verification.credentialImpact'), current.school_id, current.student_display, current.id].join('\n')))) return;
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
  if (!(await confirm(message))) return;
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

watch(schoolId, () => {
  clearSensitive();
  if (write.uncertain.value) return;
  if (access.value === 'allowed' && schoolId.value) void load();
});
watch(tab, () => {
  if (write.uncertain.value) return;
  readTask.clear();
  profileRead.clear();
  if (schoolId.value) void load();
});

async function chooseSchool(school: School) {
  if (locked.value) return;
  if (school.id !== schoolId.value && faceIDPolicy.value?.changed &&
    !(await confirm(t('page.common.leaveUnsaved')))) return;
  selectSchool(school);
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
      >
        <template v-if="currentPaged?.error.value || (tab === 'configuration' && schoolConfig.error.value)" #action>
          <Button size="small" :disabled="locked" @click="load(!!currentPaged?.next.value)">{{ t('page.common.retry') }}</Button>
        </template>
      </Alert>
      <Card :bordered="false">
        <Tabs v-model:active-key="tab">
          <TabPane
            key="reviews"
            :tab="t('page.verification.tabs.reviews')"
            :disabled="locked"
          >
            <StudentReviewQueue
              v-model:state-filter="stateFilter"
              :locked="locked || !schoolId"
              :rows="visibleApplications"
              :loading="applications.status.value === 'loading' && !applications.appending.value"
              @open="openReview"
              @refresh="load()"
            />
          </TabPane>
          <TabPane
            key="requests"
            :tab="t('page.verification.tabs.requests')"
            :disabled="locked"
          >
            <RemovalQueue
              :removals="removals"
              :locked="locked"
              :submit="runWrite"
              @saved="notice = t('page.common.saved')"
            />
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
            <Button v-if="credentialOptions.error.value && credentialUser" :disabled="locked" @click="credentialOptions.next.value ? credentialOptions.retry() : lookupCredentials(credentialUser)">
              {{ t('page.common.retry') }}
            </Button>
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
            <StudentCredential
              v-if="credential"
              :credential="credential"
              :student-profile="studentProfile"
              :locked="locked"
              @profile="showProfile"
              @manage="manageCredential"
              @recheck="scheduleSchoolDataRecheck('credential')"
            />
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
            <VerificationJobs :jobs="jobs" />
          </TabPane>
          <TabPane
            key="suggestions"
            :tab="t('page.verification.tabs.suggestions')"
            :disabled="locked"
          >
            <SchoolSuggestions
              :suggestions="suggestions"
              :locked="locked"
              :submit="runWrite"
              @saved="notice = t('page.common.saved')"
            />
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
