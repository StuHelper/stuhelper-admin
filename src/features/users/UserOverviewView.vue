<script setup lang="ts">
import type { AdminUserOverview } from '#/features/overview/api';
import type { AccountJumpDestination } from '#/shared/account-jump';

import { queryKeys } from '@stuhelper/sdk/query-keys';
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRouter } from 'vue-router';

import { Alert, Button, Card, Descriptions, DescriptionsItem, Tag } from 'ant-design-vue';

import { useMoney } from '#/features/billing/money';
import { getAdminUserOverview } from '#/features/overview/api';
import { parseAccountIdentifier, useAccountJump } from '#/shared/account-jump';
import { useScopedQuery } from '#/shared/composables/async';
import { useCapabilities } from '#/shared/capabilities';
import { useFormat } from '#/shared/format';
import { useNavigation } from '#/shared/navigation';
import { useSchoolScope } from '#/shared/school-scope';
import { useHttp, useSession } from '#/shared/session';
import AccountJumpBar from '#/shared/ui/AccountJumpBar.vue';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';

const props = defineProps<{ principal: string }>();

const { t } = useI18n();
const format = useFormat();
const money = useMoney();
const http = useHttp();
const router = useRouter();
const session = useSession();
const capabilities = useCapabilities();
const navigation = useNavigation();
const accountJump = useAccountJump();
const { schoolId: urlSchoolId } = useSchoolScope();

const decodedPrincipal = computed(() => {
  try {
    return decodeURIComponent(props.principal);
  } catch {
    return props.principal;
  }
});

const effectiveSchoolId = computed(() => urlSchoolId.value);
const actorId = computed(() => session.session.value?.profile.id ?? 'guest');
const schoolQuery = computed(() =>
  effectiveSchoolId.value ? { school: effectiveSchoolId.value } : undefined,
);

const userQuery = useScopedQuery<AdminUserOverview>(
  () =>
    queryKeys.admin.userOverview(
      {
        principalId: actorId.value,
        schoolId: effectiveSchoolId.value || undefined,
      },
      decodedPrincipal.value,
    ),
  (signal) =>
    getAdminUserOverview(http, decodedPrincipal.value, effectiveSchoolId.value || undefined, signal),
  {
    immediate: true,
    keepData: false,
    staleTime: 15_000,
    enabled: computed(() => session.state.value === 'member' && Boolean(decodedPrincipal.value)),
  },
);

const status = computed(() => {
  if (session.state.value === 'loading') return 'loading';
  if (session.state.value !== 'member') return 'error';
  if (userQuery.status.value === 'loading' && !userQuery.data.value) return 'loading';
  if (userQuery.status.value === 'error') return 'error';
  return 'ready';
});

const error = computed(() => {
  if (session.state.value === 'guest') return 'unauthenticated';
  if (session.state.value === 'error') return 'unavailable';
  return userQuery.error.value;
});

const data = computed(() => userQuery.data.value);
const degraded = computed(() => data.value?.degraded_domains ?? []);

function retryLoad() {
  if (session.state.value !== 'member') {
    void session.reload();
  } else {
    void userQuery.reload();
  }
}

function canOpenRoute(path: string, capability?: string): boolean {
  if (capability && !capabilities.has(capability)) return false;
  return navigation.canShow(path);
}

async function jumpWithAccount(destination: AccountJumpDestination, path: string) {
  const parsed = parseAccountIdentifier(decodedPrincipal.value);
  const cancel = accountJump.prepare(destination, {
    ...parsed,
    nickname: data.value?.profile?.nickname,
  });
  try {
    const failure = await router.push(
      schoolQuery.value ? { path, query: schoolQuery.value } : { path },
    );
    if (failure || router.currentRoute.value.path !== path) cancel();
  } catch (err) {
    cancel();
    throw err;
  }
}
</script>

<template>
  <AdminPage
    :title="t('userOverview.title')"
    :description="data?.profile.authorized ? data.profile.nickname : undefined"
  >
    <template #extra>
      <RouterLink :to="{ path: '/system/lookup', query: schoolQuery }">
        <Button size="small">{{ t('userOverview.backToLookup') }}</Button>
      </RouterLink>
      <Button
        size="small"
        :loading="userQuery.isFetching.value"
        @click="retryLoad"
      >
        {{ t('page.overview.todoRetry') }}
      </Button>
    </template>

    <LoadState
      v-if="status !== 'ready'"
      :status="status"
      :error="error"
      @retry="retryLoad"
    />

    <div v-else-if="data" class="flex flex-col gap-3" data-testid="user-overview-grid">
      <Alert
        v-if="degraded.length > 0"
        type="warning"
        show-icon
        :message="t('userOverview.degradedNotice', { domains: degraded.join(', ') })"
        data-testid="user-overview-degraded"
      >
        <template #action>
          <Button size="small" @click="userQuery.reload()">
            {{ t('page.overview.todoRetry') }}
          </Button>
        </template>
      </Alert>

      <Card :bordered="false" size="small" data-testid="user-overview-jumps">
        <AccountJumpBar
          :account="decodedPrincipal"
          :directory="true"
          :nickname="data.profile.nickname"
        />
      </Card>

      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <!-- Account & Sessions -->
        <Card
          v-if="data.account.authorized"
          :bordered="false"
          :title="t('userOverview.domains.account')"
          data-testid="user-domain-account"
        >
          <template #extra>
            <Tag v-if="data.account.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <Button
              v-else-if="canOpenRoute('/system/sessions')"
              type="link"
              size="small"
              @click="jumpWithAccount('sessions', '/system/sessions')"
            >
              {{ t('userOverview.actions.sessions') }}
            </Button>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.status')">
              {{ data.account.status || t('page.common.notProvided') }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.activeSessions')">
              {{ typeof data.account.active_sessions === 'number' ? format.number(data.account.active_sessions) : t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>

        <!-- Campus Verification -->
        <Card
          v-if="data.verification.authorized"
          :bordered="false"
          :title="t('userOverview.domains.verification')"
          data-testid="user-domain-verification"
        >
          <template #extra>
            <Tag v-if="data.verification.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <RouterLink
              v-else-if="canOpenRoute('/verification')"
              :to="{ path: '/verification', query: schoolQuery }"
            >
              <Button type="link" size="small">{{ t('userOverview.actions.verification') }}</Button>
            </RouterLink>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.studentActive')">
              <Tag v-if="data.verification.degraded || typeof data.verification.student_active !== 'boolean'" color="default">
                {{ t('page.common.notProvided') }}
              </Tag>
              <Tag v-else :color="data.verification.student_active ? 'green' : 'default'">
                {{ data.verification.student_active ? t('userOverview.yes') : t('userOverview.no') }}
              </Tag>
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.teacherActive')">
              <Tag v-if="data.verification.degraded || typeof data.verification.teacher_active !== 'boolean'" color="default">
                {{ t('page.common.notProvided') }}
              </Tag>
              <Tag v-else :color="data.verification.teacher_active ? 'green' : 'default'">
                {{ data.verification.teacher_active ? t('userOverview.yes') : t('userOverview.no') }}
              </Tag>
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.schools')">
              {{ [...(data.verification.student_schools ?? []), ...(data.verification.teacher_schools ?? [])].join(', ') || t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>

        <!-- Profile & Closure -->
        <Card
          v-if="data.profile.authorized"
          :bordered="false"
          :title="t('userOverview.domains.profile')"
          data-testid="user-domain-profile"
        >
          <template #extra>
            <Tag v-if="data.profile.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <RouterLink
              v-else-if="canOpenRoute('/system/closures')"
              :to="{ path: '/system/closures', query: schoolQuery }"
            >
              <Button type="link" size="small">{{ t('userOverview.actions.closures') }}</Button>
            </RouterLink>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.nickname')">
              {{ data.profile.nickname || t('page.common.notProvided') }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.profileId')">
              {{ data.profile.profile_id || t('page.common.notProvided') }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.closureState')">
              {{ data.profile.closure_state || t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>

        <!-- QQ Binding -->
        <Card
          v-if="data.qq_binding.authorized"
          :bordered="false"
          :title="t('userOverview.domains.qqBinding')"
          data-testid="user-domain-qq"
        >
          <template #extra>
            <Tag v-if="data.qq_binding.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <Button
              v-else-if="canOpenRoute('/qq-binding', 'qq-binding.manage')"
              type="link"
              size="small"
              @click="jumpWithAccount('qqBinding', '/qq-binding')"
            >
              {{ t('userOverview.actions.qqBinding') }}
            </Button>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.bound')">
              <Tag v-if="data.qq_binding.degraded || typeof data.qq_binding.bound !== 'boolean'" color="default">
                {{ t('page.common.notProvided') }}
              </Tag>
              <Tag v-else :color="data.qq_binding.bound ? 'green' : 'default'">
                {{ data.qq_binding.bound ? t('userOverview.yes') : t('userOverview.no') }}
              </Tag>
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.maskedLabel')">
              {{ data.qq_binding.masked_label || t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>

        <!-- Content Stats -->
        <Card
          v-if="data.content.authorized"
          :bordered="false"
          :title="t('userOverview.domains.content')"
          data-testid="user-domain-content"
        >
          <template #extra>
            <Tag v-if="data.content.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <RouterLink
              v-else-if="canOpenRoute('/moderation/content')"
              :to="{ path: '/moderation/content', query: schoolQuery }"
            >
              <Button type="link" size="small">{{ t('userOverview.actions.content') }}</Button>
            </RouterLink>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.reviews')">
              {{ typeof data.content.review_count === 'number' ? format.number(data.content.review_count) : t('page.common.notProvided') }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.resources')">
              {{ typeof data.content.resource_count === 'number' ? format.number(data.content.resource_count) : t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>

        <!-- Billing Wallet -->
        <Card
          v-if="data.billing.authorized"
          :bordered="false"
          :title="t('userOverview.domains.billing')"
          data-testid="user-domain-billing"
        >
          <template #extra>
            <Tag v-if="data.billing.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <Button
              v-else-if="canOpenRoute('/billing/accounts', 'billing.manage')"
              type="link"
              size="small"
              @click="jumpWithAccount('billing', '/billing/accounts')"
            >
              {{ t('userOverview.actions.billing') }}
            </Button>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.points')">
              {{ typeof data.billing.points_balance === 'number' ? format.number(data.billing.points_balance) : t('page.common.notProvided') }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.ivory')">
              {{ typeof data.billing.ivory_minor === 'number' ? money.ivory(data.billing.ivory_minor) : t('page.common.notProvided') }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.openOrders')">
              {{ typeof data.billing.open_orders_count === 'number' ? format.number(data.billing.open_orders_count) : t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>

        <!-- Guard & Restrictions -->
        <Card
          v-if="data.guard.authorized"
          :bordered="false"
          :title="t('userOverview.domains.guard')"
          data-testid="user-domain-guard"
        >
          <template #extra>
            <Tag v-if="data.guard.degraded" color="warning">{{ t('userOverview.degraded') }}</Tag>
            <Button
              v-else-if="canOpenRoute('/moderation/reading-cases', 'guard.evidence.read')"
              type="link"
              size="small"
              @click="jumpWithAccount('readingCases', '/moderation/reading-cases')"
            >
              {{ t('userOverview.actions.guard') }}
            </Button>
          </template>
          <Descriptions :column="1" size="small">
            <DescriptionsItem :label="t('userOverview.fields.restricted')">
              <Tag v-if="data.guard.degraded || typeof data.guard.restricted !== 'boolean'" color="default">
                {{ t('page.common.notProvided') }}
              </Tag>
              <Tag v-else :color="data.guard.restricted ? 'red' : 'green'">
                {{ data.guard.restricted ? (data.guard.restriction || t('userOverview.yes')) : t('userOverview.no') }}
              </Tag>
            </DescriptionsItem>
            <DescriptionsItem v-if="data.guard.restricted_until" :label="t('userOverview.fields.restrictedUntil')">
              {{ format.dateTime(data.guard.restricted_until) }}
            </DescriptionsItem>
            <DescriptionsItem :label="t('userOverview.fields.openCases')">
              {{ typeof data.guard.open_cases === 'number' ? format.number(data.guard.open_cases) : t('page.common.notProvided') }}
            </DescriptionsItem>
          </Descriptions>
        </Card>
      </div>
    </div>
  </AdminPage>
</template>
