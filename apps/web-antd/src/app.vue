<script lang="ts" setup>
import { computed } from 'vue';
import { useRoute } from 'vue-router';

import { useAntdDesignTokens } from '@vben/hooks';
import { preferences, usePreferences } from '@vben/preferences';

import { App, ConfigProvider, theme } from 'ant-design-vue';

import { antdLocale } from '#/locales';

import NotFoundView from './features/overview/NotFoundView.vue';
import { routeCapability, routeCapabilityAvailable, useCapabilities } from './shared/capabilities';

defineOptions({ name: 'App' });

const route = useRoute();
const capabilities = useCapabilities();
const required = computed(() => routeCapability(route.path));
const waiting = computed(() => !!required.value && capabilities.status.value === 'loading');
const missing = computed(() => !!required.value && !waiting.value && !routeCapabilityAvailable(route.path, capabilities.has));

const direction = computed(() => preferences.app.locale === 'ar-EG' ? 'rtl' : 'ltr');
const { isDark } = usePreferences();
const { tokens } = useAntdDesignTokens();

const tokenTheme = computed(() => {
  const dark = isDark.value;
  const algorithm = dark
    ? [theme.darkAlgorithm]
    : [theme.defaultAlgorithm];

  // antd 紧凑模式算法
  if (preferences.app.compact) {
    algorithm.push(theme.compactAlgorithm);
  }

  return {
    algorithm,
    components: dark ? undefined : { Tag: { 'orange-7': '#9b4700' } },
    // Softer motion and rounder corners than the Ant Design defaults, at a compact size.
    token: {
      ...tokens,
      ...(dark && { colorLink: '#7db7ff', colorLinkHover: '#a6ceff', colorLinkActive: '#609fea' }),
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
  <ConfigProvider :locale="antdLocale" :direction="direction" :theme="tokenTheme" :auto-insert-space-in-button="false">
    <App>
      <NotFoundView v-if="missing" disabled />
      <RouterView v-else-if="!waiting" />
    </App>
  </ConfigProvider>
</template>
