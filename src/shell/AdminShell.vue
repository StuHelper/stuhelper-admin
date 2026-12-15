<script setup lang="ts">
import { useMediaQuery } from '@vueuse/core';
import { computed, ref, useTemplateRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { RouterLink, useRoute, useRouter } from 'vue-router';

import { Button, Drawer, Dropdown, Layout, LayoutContent, LayoutHeader, LayoutSider, Menu, MenuItem, SubMenu } from 'ant-design-vue';
import { Languages, Menu as MenuIcon, Moon, PanelLeftClose, PanelLeftOpen, Search, Sun, X } from 'lucide-vue-next';

import { setLocale, supportedLocales, type SupportedLocale } from '#/locales';
import { useSession } from '#/shared/session';
import { useShellState } from '#/shared/shell-state';
import {
  preferences as uiPrefs,
  setSidebarCollapsed,
  toggleThemeMode,
  usePreferencesStore,
} from '#/stores/preferences';

import policy from '../locale-metadata.json';
import CommandPalette from './CommandPalette.vue';
import HealthBadge from './HealthBadge.vue';
import SchoolSwitcher from './SchoolSwitcher.vue';

const { t } = useI18n();
const brandIconUrl = `${import.meta.env.BASE_URL}brand.png`;
const route = useRoute();
const router = useRouter();
const prefsStore = usePreferencesStore();
const session = useSession();
const { accessMenus, commandPaletteOpen } = useShellState();

const isMobile = useMediaQuery('(max-width: 767px)');
const mobileMenuOpen = ref(false);
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
const commandHotkeyLabel = isMac ? '⌘K' : 'Ctrl K';
const isRtl = computed(() => prefsStore.direction === 'rtl');

const sidebarToggle = useTemplateRef<{ focus: () => void }>('sidebarToggle');
const mobileClose = useTemplateRef<{ focus: () => void }>('mobileClose');

function focusMenuButton(open: boolean) {
  (open ? mobileClose : sidebarToggle).value?.focus();
}

const openKeys = ref<string[]>([]);
const userToggledGroups = ref(false);

const selectedKeys = computed(() => {
  const path = route.path;
  if (path === '/guard') return ['/system/access-guard'];
  if (path === '/users/query') return ['/system/lookup'];
  return [path];
});

watch(
  [() => route.fullPath, accessMenus, isMobile],
  () => {
    if (!userToggledGroups.value) {
      openKeys.value = accessMenus.value
        .filter((item) => item.children?.length)
        .map((item) => item.path);
    }
    mobileMenuOpen.value = false;
  },
  { immediate: true },
);

function onOpenChange(keys: (string | number)[]) {
  userToggledGroups.value = true;
  openKeys.value = keys.map(String);
}

function menuLinkTarget(path: string) {
  const school = route.query.school;
  return typeof school === 'string' && school ? { path, query: { school } } : path;
}

const themeLabel = computed(() =>
  prefsStore.isDark ? t('preferences.theme.light') : t('preferences.theme.dark'),
);

const sidebarToggleLabel = computed(() =>
  isMobile.value || uiPrefs.sidebar.collapsed
    ? t('preferences.sidebar.expand')
    : t('preferences.sidebar.collapse'),
);

function toggleSidebar() {
  if (isMobile.value) {
    mobileMenuOpen.value = !mobileMenuOpen.value;
    return;
  }
  setSidebarCollapsed(!uiPrefs.sidebar.collapsed);
}

async function chooseLanguage(lang: SupportedLocale) {
  if (!(await setLocale(lang))) return;
  const { hash, path, query } = router.currentRoute.value;
  if (query.lang !== lang) {
    void router.replace({ path, query: { ...query, lang }, hash });
  }
}

const languageItems = computed(() =>
  supportedLocales.map((code) => ({
    code,
    name: policy.languages[code].name,
  })),
);
</script>

<template>
  <Layout class="min-h-screen w-full overflow-x-clip bg-background-deep">
    <LayoutSider
      v-if="!isMobile"
      :collapsed="uiPrefs.sidebar.collapsed"
      :trigger="null"
      collapsible
      :width="240"
      :collapsed-width="64"
      class="sticky top-0 h-screen overflow-y-auto border-e border-border !bg-sidebar"
    >
      <div class="flex h-14 items-center gap-2.5 px-4">
        <img :src="brandIconUrl" alt="" class="size-7 shrink-0 rounded-md" aria-hidden="true" />
        <span
          v-if="!uiPrefs.sidebar.collapsed"
          class="truncate text-sm font-semibold text-foreground"
        >
          {{ t('page.framework.title') }}
        </span>
      </div>
      <Menu
        mode="inline"
        :selected-keys="selectedKeys"
        :open-keys="uiPrefs.sidebar.collapsed ? [] : openKeys"
        :theme="prefsStore.isDark ? 'dark' : 'light'"
        class="!border-e-0 !bg-transparent"
        @update:open-keys="onOpenChange"
      >
        <template v-for="item in accessMenus" :key="item.path">
          <SubMenu v-if="item.children?.length" :key="item.path">
            <template v-if="item.icon" #icon>
              <component :is="item.icon" class="size-4" aria-hidden="true" />
            </template>
            <template #title>{{ t(item.name) }}</template>
            <MenuItem
              v-for="child in item.children"
              :key="child.path"
            >
              <RouterLink :to="menuLinkTarget(child.path)" @click="mobileMenuOpen = false">
                {{ t(child.name) }}
              </RouterLink>
            </MenuItem>
          </SubMenu>
          <MenuItem v-else :key="item.path">
            <template v-if="item.icon" #icon>
              <component :is="item.icon" class="size-4" aria-hidden="true" />
            </template>
            <RouterLink :to="menuLinkTarget(item.path)" @click="mobileMenuOpen = false">
              {{ t(item.name) }}
            </RouterLink>
          </MenuItem>
        </template>
      </Menu>
    </LayoutSider>

    <Drawer
      v-if="isMobile"
      v-model:open="mobileMenuOpen"
      :placement="isRtl ? 'right' : 'left'"
      :width="260"
      :closable="false"
      :body-style="{ padding: 0 }"
      destroy-on-close
      @after-open-change="focusMenuButton"
    >
      <div
        role="dialog"
        aria-modal="true"
        :aria-label="t('page.framework.title')"
        class="flex h-full flex-col bg-sidebar"
      >
        <div class="flex h-14 items-center justify-between border-b border-border px-4">
          <div class="flex items-center gap-2.5">
            <img :src="brandIconUrl" alt="" class="size-7 shrink-0 rounded-md" aria-hidden="true" />
            <span class="truncate text-sm font-semibold text-foreground">{{ t('page.framework.title') }}</span>
          </div>
          <Button
            ref="mobileClose"
            type="text"
            size="small"
            class="!inline-flex items-center justify-center"
            :aria-label="t('page.common.close')"
            @click="mobileMenuOpen = false"
          >
            <X class="size-4" aria-hidden="true" />
          </Button>
        </div>
        <div class="flex-1 overflow-y-auto p-2">
          <Menu
            mode="inline"
            :selected-keys="selectedKeys"
            :open-keys="openKeys"
            :theme="prefsStore.isDark ? 'dark' : 'light'"
            class="!border-e-0 !bg-transparent"
            @update:open-keys="onOpenChange"
          >
            <template v-for="item in accessMenus" :key="item.path">
              <SubMenu v-if="item.children?.length" :key="item.path">
                <template v-if="item.icon" #icon>
                  <component :is="item.icon" class="size-4" aria-hidden="true" />
                </template>
                <template #title>{{ t(item.name) }}</template>
                <MenuItem
                  v-for="child in item.children"
                  :key="child.path"
                >
                  <RouterLink :to="menuLinkTarget(child.path)" @click="mobileMenuOpen = false">
                    {{ t(child.name) }}
                  </RouterLink>
                </MenuItem>
              </SubMenu>
              <MenuItem v-else :key="item.path">
                <template v-if="item.icon" #icon>
                  <component :is="item.icon" class="size-4" aria-hidden="true" />
                </template>
                <RouterLink :to="menuLinkTarget(item.path)" @click="mobileMenuOpen = false">
                  {{ t(item.name) }}
                </RouterLink>
              </MenuItem>
            </template>
          </Menu>
        </div>
      </div>
    </Drawer>

    <Layout class="min-w-0 bg-background-deep" :inert="mobileMenuOpen">
      <LayoutHeader
        class="sticky top-0 z-20 flex !h-14 items-center justify-between gap-2 border-b border-border !bg-header/90 !px-3 backdrop-blur-md"
      >
        <div class="flex min-w-0 items-center gap-2">
          <Button
            type="text"
            size="small"
            class="!inline-flex items-center justify-center"
            ref="sidebarToggle"
            :aria-expanded="isMobile ? mobileMenuOpen : !uiPrefs.sidebar.collapsed"
            :aria-label="sidebarToggleLabel"
            @click="toggleSidebar"
          >
            <MenuIcon v-if="isMobile" class="size-4" aria-hidden="true" />
            <PanelLeftOpen v-else-if="uiPrefs.sidebar.collapsed" class="size-4" aria-hidden="true" />
            <PanelLeftClose v-else class="size-4" aria-hidden="true" />
          </Button>

          <Button
            size="small"
            class="!inline-flex items-center gap-1.5 text-muted-foreground"
            :aria-label="t('shell.command.trigger')"
            data-testid="shell-command-trigger"
            @click="commandPaletteOpen = true"
          >
            <Search class="size-3.5" aria-hidden="true" />
            <span class="hidden lg:inline">{{ t('shell.command.trigger') }}</span>
            <kbd class="hidden rounded border border-border px-1 text-[11px] sm:inline">{{ commandHotkeyLabel }}</kbd>
          </Button>

          <SchoolSwitcher v-if="!isMobile" />
        </div>

        <div class="flex shrink-0 items-center gap-1.5">
          <HealthBadge v-if="!isMobile" />

          <Button
            type="text"
            size="small"
            class="theme-toggle !inline-flex items-center justify-center"
            :aria-label="themeLabel"
            @click="toggleThemeMode"
          >
            <Sun v-if="prefsStore.isDark" class="size-4" aria-hidden="true" />
            <Moon v-else class="size-4" aria-hidden="true" />
          </Button>

          <Dropdown :trigger="['click']" :placement="isRtl ? 'bottomLeft' : 'bottomRight'">
            <Button
              type="text"
              size="small"
              class="!inline-flex items-center justify-center"
              :aria-label="t('preferences.language')"
            >
              <Languages class="size-4" aria-hidden="true" />
            </Button>
            <template #overlay>
              <Menu :selected-keys="[uiPrefs.app.locale]">
                <MenuItem
                  v-for="item in languageItems"
                  :key="item.code"
                  @click="chooseLanguage(item.code)"
                >
                  {{ item.name }}
                </MenuItem>
              </Menu>
            </template>
          </Dropdown>

          <slot name="user-dropdown"></slot>
        </div>
      </LayoutHeader>

      <div
        v-if="isMobile"
        class="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-header/80 px-3 py-1.5"
      >
        <SchoolSwitcher />
        <HealthBadge />
      </div>

      <LayoutContent class="min-w-0 overflow-x-clip">
        <!-- A page owns its initial reads and drafts for one signed-in account. -->
        <p v-if="session.state.value === 'loading'" class="p-4" role="status">{{ t('page.common.loading') }}</p>
        <RouterView v-else :key="session.session.value?.profile.id ?? 'anon'" />
      </LayoutContent>
    </Layout>

    <CommandPalette />
  </Layout>
</template>
