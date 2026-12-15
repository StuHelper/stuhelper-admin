<script setup lang="ts">
import { useI18n } from 'vue-i18n';

import { Button } from 'ant-design-vue';

import { useConfirm } from '#/shared/composables/confirm';

const props = defineProps<{ disabled: boolean }>();
const emit = defineEmits<{ confirm: [] }>();
const { t } = useI18n();
const confirm = useConfirm();

async function confirmCancellation() {
  if (!props.disabled && await confirm(t('page.verification.cancelPending.confirm'))) emit('confirm');
}
</script>

<template>
  <Button html-type="button" :disabled="disabled" @click="confirmCancellation">
    {{ t('page.verification.cancelPending.action') }}
  </Button>
</template>
