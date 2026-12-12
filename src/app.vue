<script lang="ts" setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import { App, ConfigProvider, theme } from 'ant-design-vue';

import { antdLocale } from '#/locales';
import { usePreferencesStore } from '#/stores/preferences';

import NotFoundView from './features/overview/NotFoundView.vue';
import { routeCapability, routeCapabilityAvailable, useCapabilities } from './shared/capabilities';

defineOptions({ name: 'App' });

const route = useRoute();
const capabilities = useCapabilities();
const prefsStore = usePreferencesStore();
const required = computed(() => routeCapability(route.path));
const waiting = computed(() => !!required.value && capabilities.status.value === 'loading');
const missing = computed(
  () => !!required.value && !waiting.value && !routeCapabilityAvailable(route.path, capabilities.has),
);

const tokenTheme = computed(() => {
  const dark = prefsStore.isDark;
  const algorithm = dark ? [theme.darkAlgorithm] : [theme.defaultAlgorithm];
  if (prefsStore.preferences.app.compact) {
    algorithm.push(theme.compactAlgorithm);
  }
  return {
    algorithm,
    components: dark ? undefined : { Tag: { 'orange-7': '#9b4700' } },
    token: {
      colorPrimary: dark ? '#2f8cff' : '#0071e3',
      ...(dark && {
        colorBgContainer: '#1c1c1e',
        colorBgElevated: '#242426',
        colorLink: '#7db7ff',
        colorLinkHover: '#a6ceff',
        colorLinkActive: '#609fea',
      }),
      borderRadius: 8,
      controlHeight: 32,
      fontSize: 14,
      motionDurationMid: '0.25s',
      motionEaseOut: 'cubic-bezier(.22, 1, .36, 1)',
      wireframe: false,
    },
  };
});
</script>

<template>
  <ConfigProvider
    :locale="antdLocale"
    :direction="prefsStore.direction"
    :theme="tokenTheme"
    :auto-insert-space-in-button="false"
  >
    <App>
      <NotFoundView v-if="missing" disabled />
      <RouterView v-else-if="!waiting" />
    </App>
  </ConfigProvider>
</template>
