<script setup lang="ts">
import { computed, inject } from 'vue';
import { routerKey } from 'vue-router';

import { Page } from '@vben/common-ui';
import { useI18n } from '@vben/locales';

// Vben's page frame with a large title as the page's level-one heading. The
// header sits directly on the page background, as large titles do on Apple platforms.
const props = defineProps<{ description?: string; title: string }>();
const router = inject(routerKey, null);
const { t } = useI18n();
const heading = computed(() => {
  const menuTitle = router?.currentRoute.value.meta.menuTitle;
  return typeof menuTitle === 'string' ? t(menuTitle) : props.title;
});
</script>

<template>
  <Page
    :description="description"
    content-class="!px-4 !pt-2"
    header-class="!border-0 !bg-transparent flex-wrap gap-3 !px-4 !pb-1 !pt-4"
  >
    <template #title>
      <h1 class="mb-1 text-xl font-semibold leading-tight">{{ heading }}</h1>
    </template>
    <template v-if="$slots.extra" #extra>
      <slot name="extra"></slot>
    </template>
    <slot></slot>
  </Page>
</template>
