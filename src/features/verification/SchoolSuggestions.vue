<script setup lang="ts">
import { Button, Card, Space, Tag } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { stateColor } from '#/shared/ui/state-color';
import { safeExternalUrl } from '#/shared/url';
import type { ScopedInfiniteQueryResult } from '#/shared/composables/async';
import { useVerification, type Suggestion, type Schemas } from './api';
import type { useVerificationWrite } from './verificationWrite';

const { t, te } = useI18n();
const api = useVerification();
const props = defineProps<{
  locked: boolean;
  suggestions: ScopedInfiniteQueryResult<Suggestion>;
  submit: ReturnType<typeof useVerificationWrite>['runWrite'];
}>();
const emit = defineEmits<{ saved: [] }>();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
async function decideSuggestion(row: Suggestion, approve: boolean) {
  const body: Schemas['DecisionInput'] = {
    approve,
    revision: row.revision,
  };
  await props.submit(
    `suggestion:${row.id}:${row.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'Suggestion',
        `/api/v1/admin/verification/suggestions/${encodeURIComponent(row.id)}/review`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    (saved) => {
      const { items } = props.suggestions;
      items.value = items.value.map((item) =>
        item.id === saved.id ? saved : item,
      );
      emit('saved');
    },
  );
}
</script>

<template>
  <p
    v-if="suggestions.items.value.length === 0 && suggestions.status.value === 'ready'"
    class="text-muted-foreground"
  >
    {{ t('page.common.empty') }}
  </p>
  <Card
    v-for="row in suggestions.items.value"
    :key="row.id"
    size="small"
    class="mb-3"
    :title="row.name"
  >
    <a
      v-if="safeExternalUrl(row.website)"
      :href="safeExternalUrl(row.website)"
      target="_blank"
      rel="noopener noreferrer"
      class="break-all"
    >
      {{ row.website }}
    </a>
    <span v-else class="break-all">{{ row.website }}</span>
    <p class="mt-2">
      <Tag :color="stateColor(row.state)">{{ label(`page.verification.states.${row.state}`) }}</Tag>
      <span v-if="row.note" class="ms-2 text-sm">{{ row.note }}</span>
    </p>
    <template v-if="row.state === 'pending'">
      <Space>
        <Button
          type="primary"
          :disabled="locked"
          @click="decideSuggestion(row, true)"
        >
          {{ t('page.verification.approve') }}
        </Button>
        <Button
          danger
          :disabled="locked"
          @click="decideSuggestion(row, false)"
        >
          {{ t('page.verification.reject') }}
        </Button>
      </Space>
    </template>
  </Card>
</template>
