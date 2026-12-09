import { VueQueryPlugin } from '@tanstack/vue-query';
import { useTitle } from '@vueuse/core';
import { createPinia } from 'pinia';
import { computed, createApp, watch, watchEffect } from 'vue';

import { bindAdminQueryScope, createAdminQueryClient } from '#/app/queryClient';
import { $t, setLocale, setupI18n } from '#/locales';
import {
  applyDocumentPreferences,
  isSupportedLocale,
  preferences,
} from '#/stores/preferences';

import App from './app.vue';
import { catalogJumpKey, createCatalogJumpStore } from './features/academic/catalogJump';
import { createLegalMenuAccess } from './features/legal/menu-access';
import {
  createTeacherHomepageAccess,
  teacherHomepageAccessKey,
} from './features/teacher-homepage/access';
import { availableMenus, menus } from './menus';
import { menuTitleKey } from './navigation';
import { router } from './router';
import { accountJumpKey, createAccountJumpStore } from './shared/account-jump';
import { mediaFetch } from './shared/api/media';
import { hostFetchKey, imageFetchKey, sessionFetch } from './shared/api/transport';
import {
  capabilitiesKey,
  createCapabilities,
  routeCapabilityAvailable,
} from './shared/capabilities';
import { createNavigation, navigationKey } from './shared/navigation';
import { createSessionStore, sessionKey } from './shared/session';
import { createShellState, shellStateKey } from './shared/shell-state';

import './styles/theme.css';

async function bootstrap(fetcher: typeof fetch = sessionFetch) {
  applyDocumentPreferences();

  const app = createApp(App);
  const pinia = createPinia();
  app.use(pinia);

  const queryClient = createAdminQueryClient();
  app.use(VueQueryPlugin, { queryClient });

  const capabilities = createCapabilities(fetcher);
  app.provide(capabilitiesKey, capabilities);
  void capabilities.load();

  const session = createSessionStore(fetcher);
  const navigation = createNavigation(fetcher, session.invalidate);
  const menuGroups = new Set(menus.filter((menu) => menu.children).map((menu) => menu.path));

  watch(
    session.session,
    (current) => void navigation.changeSession(current),
    { immediate: true, flush: 'sync' },
  );

  const teacherHomepageAccess = createTeacherHomepageAccess(session, fetcher);
  const legalMenu = createLegalMenuAccess(fetcher);
  watch(
    [
      () => session.authenticatedSession.value?.csrf_token,
      () =>
        session.authenticatedSession.value?.consent_required || session.session.value?.administrator,
    ],
    ([, mayManage]) => legalMenu.changeSession(!!mayManage),
    { flush: 'sync' },
  );

  const accountJump = createAccountJumpStore();
  const catalogJump = createCatalogJumpStore();
  const shellState = createShellState();

  app
    .provide(hostFetchKey, legalMenu.transport)
    .provide(imageFetchKey, fetcher === sessionFetch ? mediaFetch : fetcher)
    .provide(sessionKey, session)
    .provide(navigationKey, navigation)
    .provide(shellStateKey, shellState)
    .provide(
      menuTitleKey,
      computed(() => {
        const label = router.currentRoute.value.meta.menuTitle;
        return typeof label === 'string' ? label : undefined;
      }),
    )
    .provide(teacherHomepageAccessKey, teacherHomepageAccess)
    .provide(accountJumpKey, accountJump)
    .provide(catalogJumpKey, catalogJump);

  const principalId = computed(() => session.session.value?.profile.id);
  const activeSchoolId = computed(() => {
    const fromQuery = router.currentRoute.value.query.school;
    return typeof fromQuery === 'string' && fromQuery.trim() ? fromQuery.trim() : undefined;
  });
  bindAdminQueryScope(queryClient, principalId, activeSchoolId);

  watch(
    principalId,
    (next, previous) => {
      if (previous && previous !== next) {
        accountJump.clear();
        catalogJump.clear();
      }
    },
  );
  void session.reload();

  await setupI18n(app);

  watchEffect(() => {
    shellState.accessMenus.value = availableMenus(
      capabilities.has,
      legalMenu.allowed.value,
      undefined,
      (path) =>
        menuGroups.has(path) ||
        path.startsWith('/system/legal/') ||
        navigation.canShow(path),
    );
  });

  app.use(router);

  watch(
    () => router.currentRoute.value.query.lang,
    (raw) => {
      const candidate = typeof raw === 'string' ? raw : undefined;
      if (isSupportedLocale(candidate) && candidate !== preferences.app.locale) {
        void setLocale(candidate);
      }
    },
    { immediate: true },
  );

  watch(
    () => preferences.app.locale,
    (locale) => {
      const { hash, path, query } = router.currentRoute.value;
      if (query.lang !== undefined && query.lang !== locale) {
        void router.replace({ path, query: { ...query, lang: locale }, hash });
      }
    },
  );

  watch(
    [
      () => {
        const { matched, path } = router.currentRoute.value;
        if (path === '/moderation/queue' && !capabilities.has('moderation.tasks')) {
          return '';
        }
        return matched.length > 0 ? path : '';
      },
      teacherHomepageAccess.owner,
      teacherHomepageAccess.school,
      teacherHomepageAccess.platformAdmin,
    ],
    ([path]) => {
      if (path) teacherHomepageAccess.discover(path);
    },
    { immediate: true },
  );

  const pageTitle = useTitle();
  watchEffect(() => {
    if (preferences.app.dynamicTitle) {
      const current = router.currentRoute.value;
      const disabled =
        capabilities.status.value !== 'loading' &&
        !routeCapabilityAvailable(current.path, capabilities.has);
      const routeTitle = disabled ? 'page.errors.disabled' : current.meta?.title;
      pageTitle.value =
        (typeof routeTitle === 'string' ? `${$t(routeTitle)} - ` : '') + preferences.app.name;
    }
  });

  app.mount('#app');
}

export { bootstrap };
