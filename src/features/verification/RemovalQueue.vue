<script setup lang="ts">
import { Button, Card, Space } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { useConfirm } from '#/shared/composables/confirm';
import { useFormat } from '#/shared/format';
import type { ScopedInfiniteQueryResult } from '#/shared/composables/async';
import { useVerification, type RemovalRequest, type Schemas } from './api';
import type { useVerificationWrite } from './verificationWrite';

const { t, te } = useI18n();
const confirm = useConfirm();
const api = useVerification();
const format = useFormat();
const props = defineProps<{
  locked: boolean;
  removals: ScopedInfiniteQueryResult<RemovalRequest>;
  submit: ReturnType<typeof useVerificationWrite>['runWrite'];
}>();
const emit = defineEmits<{ saved: [] }>();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
async function decideRemoval(row: RemovalRequest, approve: boolean) {
  if (props.locked) return;
  if (approve && !(await confirm([t('page.verification.approve'), label(`page.verification.removalKind.${row.kind}`), row.school_id, row.credential_id, row.id].join('\n')))) return;
  const body: Schemas['DecisionInput'] = {
    approve,
    revision: row.revision,
  };
  await props.submit(
    `removal:${row.id}:${row.revision}`,
    body,
    (frozen, key) =>
      api.write(
        'RemovalRequest',
        `/api/v1/admin/verification/requests/${encodeURIComponent(row.id)}/review`,
        frozen,
        'POST',
        undefined,
        key,
      ),
    () => {
      const { items } = props.removals;
      items.value = items.value.filter((item) => item.id !== row.id);
      emit('saved');
    },
  );
}
</script>

<template>
  <p
    v-if="removals.items.value.length === 0 && removals.status.value === 'ready'"
    class="text-muted-foreground"
  >
    {{ t('page.verification.noRequests') }}
  </p>
  <Card
    v-for="row in removals.items.value"
    :key="row.id"
    size="small"
    class="mb-3"
    :title="label(`page.verification.removalKind.${row.kind}`)"
  >
    <p class="whitespace-pre-wrap">{{ row.reason }}</p>
    <p class="text-muted-foreground text-xs">{{ format.dateTime(row.created_at) }}</p>
    <Space>
      <Button
        type="primary"
        :disabled="locked"
        @click="decideRemoval(row, true)"
      >
        {{ t('page.verification.approve') }}
      </Button>
      <Button
        danger
        :disabled="locked"
        @click="decideRemoval(row, false)"
      >
        {{ t('page.verification.reject') }}
      </Button>
    </Space>
  </Card>
</template>
