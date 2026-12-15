<script setup lang="ts">
import type {
  Application,
  Schemas,
  School,
  TeacherCredential,
} from './api';

import type { CatalogObject } from '#/features/academic/api';
import type { UserMatch } from '#/features/information-query/api';
import type { ReadRequest } from '#/shared/composables/async';

import {
  computed,
  getCurrentInstance,
  inject,
  ref,
  shallowRef,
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
  Table,
  TabPane,
  Tabs,
  Tag,
} from 'ant-design-vue';

import { useCatalogReadAccess } from '#/features/academic/catalogReadAccess';
import { useAcademicAdmin } from '#/features/academic/api';
import UserSearch from '#/features/information-query/UserSearch.vue';
import { ApiError, errorCode } from '#/shared/api/errors';
import { useLatestRequest, useScopedInfiniteQuery, useTask } from '#/shared/composables/async';
import { useConfirm } from '#/shared/composables/confirm';
import { useLeaveGuard } from '#/shared/composables/leave';
import { useFormat } from '#/shared/format';
import { useEnumRouteQuery } from '#/shared/route-query';
import { sessionKey } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import TeacherReviewDrawer from './TeacherReviewDrawer.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stateColor } from '#/shared/ui/state-color';

import { useVerification } from './api';
import { useReviewTarget } from './applicationReview';
import SchoolSelect from './SchoolSelect.vue';
import { useCredentialOptions } from './verificationLists';
import { useVerificationSchool } from './verificationSchool';
import { useReviewNavigation } from './reviewNavigation';
import { useVerificationWrite } from './verificationWrite';

/**
 * Teacher verification per school: review photographed teaching evidence and
 * bind the applicant to canonical catalog teacher profiles, or look up a
 * teacher qualification and revoke it. Teacher review is independent of student
 * verification; the server rejects self-review and teachers from another school.
 */
type Tab = 'credentials' | 'reviews';
const applicationStates: Application['state'][] = ['pending_review', 'supplement_required', 'approved', 'rejected', 'expired', 'deleted'];

const { t } = useI18n();
const confirm = useConfirm();
const format = useFormat();
const errorText = useErrorText();
const api = useVerification();
const catalog = useAcademicAdmin();
const { canMaintain, loading: checkingCatalog } = useCatalogReadAccess();
const session = getCurrentInstance()
  ? inject(sessionKey, undefined)
  : undefined;
const { schoolDirectory, access, accessError, schools, schoolId, selectSchool } = useVerificationSchool(api);
const { write, runWrite, retryWrite, error, notice } = useVerificationWrite(() => locked.value, clearSensitive);

const tab = useEnumRouteQuery<Tab>('tab', ['reviews', 'credentials'] as const, 'reviews');
const stateFilter = useEnumRouteQuery<'' | Application['state']>(
  'state',
  ['', ...applicationStates] as const,
  '',
);
const readTask = useTask({ onDenied: deniedList });
const busy = readTask.busy;

const activeError = computed(() => error.value || (tab.value === 'credentials' ? credentialOptions.error.value : '') || applications.error.value);
const locked = computed<boolean>(
  () => busy.value || checkingCatalog.value || applications.status.value === 'loading' || write.busy.value || write.uncertain.value,
);

// Pending teacher applications of the chosen school, ordered by ID.
const applications = useScopedInfiniteQuery<Application>(
  (s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "verification", "TeacherView", schoolId.value, "applications"], async (after, signal) => {
    if (!schoolId.value) return { items: [], next: '' };
    return api.list(
      'Application',
      `/api/v1/admin/verification/schools/${encodeURIComponent(schoolId.value)}/teacher-applications`,
      { after, signal },
    );
  },
  { onDenied: deniedList },
);

// Review drawer: the submitted form, its materials and the teacher profiles to bind.
const { reviewing, form, pictures, expiry, loadReviewTarget: readTarget, clearReview } = useReviewTarget(api, async (id, signal) => {
  const form = await api.get('TeacherForm', `/api/v1/admin/verification/applications/${id}/teacher-form`, signal);
  return { form, materials: form.material_ids.map(id => ({ id, type: 'application/pdf' })) };
});
const teacherIds = ref<string[]>([]);
const teacherOptions = ref<CatalogObject[]>([]);
const searching = ref(false);
const teacherSearch = useLatestRequest();

// Qualification lookup and revocation.
const { credentialOptions, credentialUser } = useCredentialOptions(api, 'TeacherCredential', schoolId, schools, deniedList);
const credential = shallowRef<TeacherCredential>();
const credentialNames = ref(new Map<string, CatalogObject>());

const visibleApplications = computed(() =>
  stateFilter.value ? applications.items.value.filter((item) => item.state === stateFilter.value) : applications.items.value,
);
const stateOptions = computed(() => [
  { value: '', label: t('page.common.all') },
  ...applicationStates.map((value) => ({ value, label: t(`page.verification.states.${value}`) })),
]);

function resetTeacherReview() {
  teacherSearch.clear();
  searching.value = false;
  teacherIds.value = [];
  teacherOptions.value = [];
  clearReview();
}

function deniedList(cause: ApiError) {
  clearSensitive();
  error.value = errorCode(cause);
}

function clearSensitive() {
  readTask.clear();
  applications.clear();
  resetTeacherReview();
  notice.value = '';
  credentialUser.value = undefined;
  credentialOptions.clear();
  credential.value = undefined;
  credentialNames.value = new Map();
}

watch(
  () => session?.session.value?.profile.id,
  (id, previous) => {
    if (previous && id !== previous) clearSensitive();
  },
  { flush: 'sync' },
);

async function readAction(work: (request: ReadRequest) => Promise<void>) {
  if (locked.value) return;
  error.value = '';
  notice.value = '';
  write.dismiss();
  await readTask.run(work);
  if (readTask.error.value) error.value = readTask.error.value;
}

async function load(append = false) {
  if (write.uncertain.value || write.busy.value) return;
  error.value = '';
  notice.value = '';
  write.dismiss();
  if (!schoolId.value) return;
  await (append ? applications.loadMore() : applications.reload());
}

async function loadReviewTarget(row: Application, request: ReadRequest) {
  resetTeacherReview();
  await readTarget(row, request);
  if (request.isCurrent() && form.value) void searchTeachers(form.value.name);
}

async function downloadMaterial(id: string, size?: number) {
  const application = reviewing.value;
  if (application) await readAction(({ signal }) => api.downloadMaterial(application.id, id, size, signal));
}
async function openReview(row: Application) {
  await readAction(request => loadReviewTarget(row, request));
}
async function searchTeachers(query: string) {
  const school = reviewing.value?.school_id;
  if (!school) return;
  const { isCurrent, signal } = teacherSearch.start();
  searching.value = true;
  try {
    const page = await catalog.objects({
      kind: 'teacher',
      school_id: school,
      q: query.trim() || undefined,
      limit: 20,
    }, signal, canMaintain(school));
    if (!isCurrent()) return;
    // Keep chosen profiles visible while the search shows other names.
    const chosen = teacherOptions.value.filter((item) =>
      teacherIds.value.includes(item.id),
    );
    teacherOptions.value = [
      ...chosen,
      ...page.items.filter((item) => !teacherIds.value.includes(item.id)),
    ];
  } catch (error_) {
    if (isCurrent()) error.value = errorCode(error_);
  } finally {
    if (isCurrent()) searching.value = false;
  }
}

const dirty = computed(() => Boolean(reviewing.value && (expiry.value || teacherIds.value.length > 0)));
const { autoNext, neighbour, moveReview, finishReview } = useReviewNavigation(
  applications, visibleApplications, reviewing, readTask, loadReviewTarget, resetTeacherReview, dirty, locked, error,
);
useLeaveGuard(() => {
  if (write.uncertain.value) return t('page.common.leaveUncertain');
  return dirty.value || locked.value ? t('page.common.leaveUnsaved') : '';
});

async function closeReview() {
  if (locked.value || (dirty.value && !(await confirm(t('page.common.leaveUnsaved'))))) return;
  write.dismiss();
  resetTeacherReview();
}

async function review(decision: Schemas['TeacherReviewInput']['decision']) {
  const row = reviewing.value;
  if (!row) return;
  const body: Schemas['TeacherReviewInput'] = {
    decision,
    revision: row.revision,
    ...(decision === 'approve' ? { teacher_ids: [...teacherIds.value], expires_at: expiry.value ?? null } : {}),
  };
  await runWrite(
    `teacher-review:${row.id}:${row.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'Application',
        `/api/v1/admin/verification/applications/${encodeURIComponent(row.id)}/teacher-review`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    async () => {
      notice.value = t(`page.teacherVerification.done.${decision}`);
      await finishReview(row);
    },
  );
}

async function openCredential(row: TeacherCredential) {
  await readAction(async ({ signal, isCurrent }) => {
    credential.value = undefined;
    credentialNames.value = new Map();
    const found = await api.get('TeacherCredential', `/api/v1/admin/verification/teacher-credentials/${encodeURIComponent(row.id)}`, signal);
    if (!isCurrent()) return;
    credential.value = found;
    const names = await catalog.lookup(found.teacher_ids, signal, canMaintain(found.school_id));
    if (isCurrent()) credentialNames.value = names;
  });
}

function selectCredentialUser(user: undefined | UserMatch) {
  error.value = '';
  readTask.clear();
  credentialOptions.clear();
  credential.value = undefined;
  credentialNames.value = new Map();
  credentialUser.value = user;
  if (user) void lookupCredentials(user);
}

async function lookupCredentials(user: UserMatch) {
  await credentialOptions.reload();
  if (credentialUser.value !== user || credentialOptions.error.value) return;
  const [only] = credentialOptions.items.value;
  if (only && credentialOptions.items.value.length === 1 && !credentialOptions.next.value) await openCredential(only);
}

async function revoke() {
  const current = credential.value;
  if (!current || locked.value || current.state !== 'active') return;
  if (!(await confirm([t('page.verification.revoke'), t('page.teacherVerification.revokeHint'), current.school_id, current.id].join('\n')))) return;
  const body: Schemas['CredentialActionInput'] = {
    revision: current.revision,
  };
  await runWrite(
    `teacher-revoke:${current.id}:${current.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'TeacherCredential',
        `/api/v1/admin/verification/teacher-credentials/${encodeURIComponent(current.id)}/revoke`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    (updated) => {
      credential.value = updated;
      notice.value = t('page.teacherVerification.revoked');
    },
  );
}

watch(schoolId, () => {
  clearSensitive();
  if (write.uncertain.value) return;
  if (schoolId.value && tab.value === 'reviews') void load();
});
watch(tab, () => {
  if (schoolId.value && tab.value === 'reviews') void load();
});

const schoolName = (id: string) =>
  schools.value.find((item) => item.id === id)?.name ?? id;
const columns = computed(() => [
  { key: 'state', title: t('page.common.status') },
  { key: 'created', title: t('page.common.createdAt') },
  { key: 'updated', title: t('page.common.updatedAt') },
  { key: 'action', title: t('page.common.operation') },
]);
const disclosureText = (items: readonly string[]) =>
  items.length > 0
    ? format.value.list(
        items.map((item) => t(`page.teacherVerification.disclosure.${item}`)),
      )
    : t('page.teacherVerification.nothingPublic');
function chooseSchool(school: School) {
  if (!locked.value) selectSchool(school);
}
</script>

<template>
  <AdminPage
    :title="t('page.teacherVerification.title')"
    :description="t('page.teacherVerification.intro')"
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
            :tab="t('page.teacherVerification.tabs.reviews')"
            :disabled="locked"
          >
            <Form layout="inline" class="mb-4">
              <FormItem :label="t('page.common.school')" html-for="teacher-school">
                <SchoolSelect
                  input-id="teacher-school"
                  :model-value="schoolId"
                  :schools="schools"
                  class="w-64 max-w-full"
                  :disabled="locked"
                  @select="chooseSchool"
                />
              </FormItem>
              <FormItem :label="t('page.common.status')" html-for="teacher-state-filter">
                <Select id="teacher-state-filter" v-model:value="stateFilter" class="w-44 max-w-full" :disabled="locked" :options="stateOptions" />
              </FormItem>
              <FormItem>
                <Button :disabled="locked || !schoolId" @click="load()">
                  {{ t('page.common.refresh') }}
                </Button>
              </FormItem>
            </Form>
            <Table
              :columns="columns"
              :data-source="visibleApplications"
              :pagination="false"
              row-key="id"
              size="middle"
              :loading="applications.status.value === 'loading' && !applications.appending.value"
              :scroll="{ x: 560 }"
              :locale="{ emptyText: t('page.teacherVerification.empty') }"
            >
              <template #bodyCell="{ column, record }">
                <template v-if="column.key === 'state'">
                  <Tag :color="stateColor(record.state)">{{ t(`page.verification.states.${record.state}`) }}</Tag>
                </template>
                <template v-else-if="column.key === 'created'">
                  {{ format.dateTime(record.created_at) }}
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
            <div class="mt-4 flex justify-center">
              <Button v-if="applications.next.value" :disabled="locked" @click="load(true)">
                {{ t('page.common.loadMore') }}
              </Button>
            </div>
          </TabPane>
          <TabPane
            key="credentials"
            :tab="t('page.teacherVerification.tabs.credentials')"
            :disabled="locked"
          >
            <UserSearch
              class="mb-4 max-w-2xl"
              selector
              input-id="teacher-credential-user"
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
                  {{ schoolName(row.school_id) }} · {{ t(`page.verification.states.${row.state}`) }} · {{ format.dateTime(row.verified_at) }}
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
                <DescriptionsItem :label="t('page.common.school')">
                  {{ schoolName(credential.school_id) }}
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.common.status')">
                  <Tag :color="credential.state === 'active' ? 'green' : undefined">
                    {{ t(`page.verification.states.${credential.state}`) }}
                  </Tag>
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.teacherVerification.profiles')">
                  {{
                    format.list(
                      credential.teacher_ids.map(
                        (id) => credentialNames.get(id)?.name ?? t('page.common.notProvided'),
                      ),
                    )
                  }}
                </DescriptionsItem>
                <DescriptionsItem :label="t('page.teacherVerification.public')">
                  {{ disclosureText(credential.disclosures) }}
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
                <DescriptionsItem
                  v-if="credential.note"
                  :label="t('page.verification.note')"
                >
                  {{ credential.note }}
                </DescriptionsItem>
              </Descriptions>
              <template v-if="credential.state === 'active'">
                <p class="text-muted-foreground mb-2 text-sm">
                  {{ t('page.teacherVerification.revokeHint') }}
                </p>
                <Button
                  danger
                  :loading="write.busy.value"
                  :disabled="locked"
                  @click="revoke"
                >
                  {{ t('page.verification.revoke') }}
                </Button>
              </template>
            </template>
          </TabPane>
        </Tabs>
      </Card>
    </div>

    <TeacherReviewDrawer
      v-model:auto-next="autoNext"
      v-model:teacher-ids="teacherIds"
      v-model:expiry="expiry"
      :reviewing="reviewing"
      :form="form"
      :school-name="schoolName"
      :disclosure-text="disclosureText"
      :pictures="pictures"
      :previous="!!neighbour(-1)"
      :next="!!neighbour(1)"
      :locked="locked"
      :busy="busy"
      :teacher-options="teacherOptions"
      :searching="searching"
      :write="write"
      :active-error="activeError"
      @move="moveReview"
      @close="closeReview"
      @review="review"
      @download="downloadMaterial"
      @retry="retryWrite"
      @search="searchTeachers"
    />
  </AdminPage>
</template>
