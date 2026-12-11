<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { Button, TabPane, Tabs } from 'ant-design-vue';

import { useAvatarReview } from '#/features/avatar-review/api';
import AvatarReviewQueue from '#/features/avatar-review/AvatarReviewQueue.vue';
import { useProfileScreening } from '#/features/profile-screening/api';
import NicknameReviewQueue from '#/features/profile-screening/NicknameReviewQueue.vue';
import ScreeningSettingsDialog from '#/features/profile-screening/ScreeningSettingsDialog.vue';
import {
  avatarReviewCapability,
  nicknameReviewCapability,
  screeningConfigCapability,
  useCapabilities,
} from '#/shared/capabilities';
import { useOptionalRouteQuery } from '#/shared/route-query';
import { useScopedQuery } from '#/shared/composables/async';
import { useSession } from '#/shared/session';
import AdminPage from '#/shared/ui/AdminPage.vue';
import LoadState from '#/shared/ui/LoadState.vue';

import { withAdminSchool } from './scoped-route';

const ModerationQueue = defineAsyncComponent(withAdminSchool('moderation.manage', () => import('./ModerationView.vue')));

const { t } = useI18n();
const capabilities = useCapabilities();
const session = useSession();
const avatar = useAvatarReview();
const profiles = useProfileScreening();
const owner = computed(() => session.state.value === 'member' ? session.session.value?.profile.id : undefined);
const contentAvailable = computed(() => capabilities.has('moderation.tasks'));
const avatarAccess = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationWorkbench", "avatarAccess"], (signal) => avatar.list('', signal, 1));
const nicknameAccess = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationWorkbench", "nicknameAccess"], (signal) => profiles.list('', signal, 1));
const configAccess = useScopedQuery((s) => [s.principalId ?? 'anon', s.schoolId ?? 'global', "academic", "ModerationWorkbench", "configAccess"], profiles.settings);
const settingsOpen = ref(false);
const category = useOptionalRouteQuery('tab', 'content', 'replace');
let lastOwner: string | undefined;

function reloadAccess() {
  const currentOwner = owner.value;
  if (lastOwner !== undefined && lastOwner !== currentOwner) {
    avatarAccess.clear();
    nicknameAccess.clear();
    configAccess.clear();
    settingsOpen.value = false;
    category.value = 'content';
  }
  lastOwner = currentOwner;
  if (!currentOwner || capabilities.status.value === 'loading') return;
  if (capabilities.has(avatarReviewCapability) && avatarAccess.status.value === 'idle') void avatarAccess.reload();
  if (capabilities.has(nicknameReviewCapability) && nicknameAccess.status.value === 'idle') void nicknameAccess.reload();
  if (capabilities.has(screeningConfigCapability) && configAccess.status.value === 'idle') void configAccess.reload();
}
watch([owner, capabilities.status], reloadAccess, { immediate: true, flush: 'sync' });

const avatarAllowed = computed(() => avatarAccess.status.value === 'ready');
const nicknameAllowed = computed(() => nicknameAccess.status.value === 'ready');
const configurationAllowed = computed(() => configAccess.status.value === 'ready');
const categories = computed(() => [
  ...(contentAvailable.value ? ['content'] : []),
  ...(avatarAllowed.value ? ['avatars'] : []),
  ...(nicknameAllowed.value ? ['nicknames'] : []),
]);
const current = computed(() => categories.value.includes(category.value) ? category.value : categories.value[0]);
const loading = computed(() => [avatarAccess, nicknameAccess, configAccess].some((entry) => entry.status.value === 'loading'));
const accessError = computed(() => [avatarAccess, nicknameAccess, configAccess].find((entry) => entry.error.value)?.error.value ?? '');

function closeConfiguration() {
  settingsOpen.value = false;
}

function denyConfiguration() {
  closeConfiguration();
  configAccess.clear();
}
</script>

<template>
  <AdminPage :title="t('page.moderation.queueTitle')" :description="current === 'content' ? t('page.moderation.queueIntro') : undefined">
    <template v-if="configurationAllowed" #extra>
      <Button @click="settingsOpen = true">{{ t('page.profileScreening.title') }}</Button>
    </template>
    <Tabs
      v-if="current"
      :key="owner"
      :active-key="current"
      :tab-bar-style="categories.length === 1 && current === 'content' ? { display: 'none' } : undefined"
      @change="category = String($event)"
    >
      <TabPane v-if="contentAvailable" key="content" :tab="t('page.avatarReview.contentCategory')">
        <ModerationQueue mode="queue" embedded :active="current === 'content'" />
      </TabPane>
      <TabPane v-if="avatarAllowed" key="avatars" :tab="t('page.avatarReview.title')">
        <AvatarReviewQueue :active="current === 'avatars'" @denied="avatarAccess.clear()" />
      </TabPane>
      <TabPane v-if="nicknameAllowed" key="nicknames" :tab="t('page.nicknameReview.title')">
        <NicknameReviewQueue :active="current === 'nicknames'" @denied="nicknameAccess.clear()" />
      </TabPane>
    </Tabs>
    <LoadState
      v-else-if="!configurationAllowed"
      :status="loading ? 'loading' : 'error'"
      :error="accessError || 'forbidden'"
      @retry="reloadAccess"
    />
    <ScreeningSettingsDialog v-if="settingsOpen && configurationAllowed" @close="closeConfiguration" @denied="denyConfiguration" />
  </AdminPage>
</template>
