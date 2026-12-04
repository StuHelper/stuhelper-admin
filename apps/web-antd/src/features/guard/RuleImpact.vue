<script setup lang="ts">
import type { RuleImpact } from './policyApi';

import { useI18n } from '@vben/locales';

import { useFormat } from '#/shared/format';

defineProps<{ rows: RuleImpact[] }>();
const { t } = useI18n();
const format = useFormat();
</script>

<template>
  <p v-if="rows.length === 0">{{ t('page.accessGuard.metrics.empty') }}</p>
  <div v-else class="max-w-full overflow-x-auto" tabindex="0" role="region" :aria-label="t('page.accessGuard.metrics.heading')">
    <table class="w-full text-start">
      <thead>
        <tr class="border-b">
          <th scope="col" class="p-2 text-start">{{ t('page.accessGuard.metrics.rule') }}</th>
          <th scope="col" class="p-2 text-start">{{ t('page.accessGuard.metrics.window') }}</th>
          <th scope="col" class="p-2 text-start">{{ t('page.accessGuard.metrics.hits') }}</th>
          <th scope="col" class="p-2 text-start">{{ t('page.accessGuard.metrics.accounts') }}</th>
          <th scope="col" class="p-2 text-start">{{ t('page.accessGuard.metrics.requests') }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="`${row.key.category}:${row.key.rule}:${row.key.window_seconds}`" class="border-b">
          <th scope="row" class="p-2 text-start font-normal">
            {{ t(`page.accessGuard.category.${row.key.category}`) }} · {{ t(`page.accessGuard.rule.${row.key.rule}`) }}
          </th>
          <td class="p-2">{{ format.number(row.key.window_seconds) }}</td>
          <td class="p-2">{{ format.number(row.shadow_hits) }}</td>
          <td class="p-2">{{ format.number(row.affected_accounts) }}</td>
          <td class="p-2">{{ format.number(row.affected_requests) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
