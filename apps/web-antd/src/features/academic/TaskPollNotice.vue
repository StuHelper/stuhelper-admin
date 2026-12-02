<script setup lang="ts">
import { useI18n } from '@vben/locales';

import { Alert, Button } from 'ant-design-vue';

defineEmits<{ refresh: [] }>();
const { t } = useI18n();
</script>

<template>
  <Alert type="warning" show-icon :message="t('page.moderation.deliveryStatusPending')">
    <template #action>
      <Button size="small" @click="$emit('refresh')">{{ t('page.common.refresh') }}</Button>
    </template>
  </Alert>
</template>
