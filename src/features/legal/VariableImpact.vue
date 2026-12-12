<script setup lang="ts">
import { computed } from 'vue';
import { Button } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import LoadState from '#/shared/ui/LoadState.vue';
import type { AdminDocumentMetadata } from './api';
import type { useVariableImpact } from './variableImpact';

const props = defineProps<{ impact: ReturnType<typeof useVariableImpact>; impactKey: string; locked: boolean }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
function versionKey(version: AdminDocumentMetadata) {
  return `${version.slug}/${version.version}`;
}
const impactVersions = computed(() => [
  ...new Map(
    props.impact.items.value.map((version) => [versionKey(version), version]),
  ).values(),
]);
</script>

<template>
  <p class="text-muted-foreground mb-3">
    {{
      t('page.legal.variables.impactedDescription', { key: impactKey })
    }}
  </p>
  <LoadState
    v-if="impact.status.value !== 'ready'"
    :status="impact.status.value"
    :error="impact.error.value"
    @retry="emit('retry')"
  />
  <p
    v-if="
      impact.status.value === 'ready' &&
      !impact.next.value &&
      impactVersions.length === 0
    "
  >
    {{ t('page.legal.variables.noImpact') }}
  </p>
  <ul v-if="impactVersions.length > 0" class="divide-border divide-y">
    <li
      v-for="version in impactVersions"
      :key="versionKey(version)"
      class="py-2 [overflow-wrap:anywhere]"
    >
      <bdi>{{
        t('page.legal.variables.documentVersion', {
          title: version.title,
          slug: version.slug,
          version: version.version,
        })
      }}</bdi>
    </li>
  </ul>
  <template v-if="impact.next.value">
    <p class="text-muted-foreground mb-2 mt-3">
      {{ t('page.legal.variables.impactPartial') }}
    </p>
    <Button
      v-if="impact.status.value !== 'error'"
      :disabled="locked || impact.status.value === 'loading'"
      :loading="impact.appending.value"
      @click="impact.loadMore"
    >
      {{ t('page.legal.variables.continueImpact') }}
    </Button>
  </template>
</template>
