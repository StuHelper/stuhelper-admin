<script setup lang="ts">
import { Alert, Button, Input, Modal } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import { formatPolicyValue, type PolicyDescriptor } from './api';

defineProps<{
  target: PolicyDescriptor | null;
  before: unknown;
  after: unknown;
  busy: boolean;
  conflict: boolean;
  error: string;
}>();
const reason = defineModel<string>('reason', { required: true });
const emit = defineEmits<{ confirm: []; cancel: []; reload: [] }>();
const { t } = useI18n();
</script>

<template>
  <Modal
    :open="Boolean(target)"
    :title="t('policyCenter.diffModal.title')"
    :confirm-loading="busy"
    :ok-button-props="{ disabled: conflict || busy }"
    :ok-text="t('policyCenter.diffModal.confirm')"
    :cancel-text="t('page.common.cancel')"
    @ok="emit('confirm')"
    @cancel="emit('cancel')"
  >
    <div v-if="target" class="flex flex-col gap-3" data-testid="policy-diff-modal">
      <div class="rounded-lg bg-muted p-3 text-sm [overflow-wrap:anywhere]">
        <div class="font-medium">{{ target.key }}</div>
        <div class="mt-2 grid grid-cols-2 gap-2">
          <div>
            <div class="text-xs text-muted-foreground">{{ t('policyCenter.diffModal.before') }}</div>
            <code class="text-foreground">{{ formatPolicyValue(before, target.value_type) }}</code>
          </div>
          <div>
            <div class="text-xs text-muted-foreground">{{ t('policyCenter.diffModal.after') }}</div>
            <code class="font-semibold text-primary">{{ formatPolicyValue(after, target.value_type) }}</code>
          </div>
        </div>
      </div>

      <Alert
        v-if="conflict"
        type="warning"
        show-icon
        :message="error"
        data-testid="policy-conflict-alert"
      >
        <template #action>
          <Button size="small" @click="emit('reload')">
            {{ t('policyCenter.actions.reloadLatest') }}
          </Button>
        </template>
      </Alert>
      <Alert
        v-else-if="error"
        type="error"
        show-icon
        :message="error"
        data-testid="policy-error-alert"
      />

      <div class="flex flex-col gap-1">
        <label for="policy-save-reason" class="text-xs font-medium text-muted-foreground">
          {{ t('policyCenter.diffModal.reasonLabel') }}
        </label>
        <Input
          id="policy-save-reason"
          v-model:value="reason"
          :placeholder="t('policyCenter.diffModal.reasonPlaceholder')"
          data-testid="policy-reason-input"
        />
      </div>
    </div>
  </Modal>
</template>
