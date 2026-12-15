<script setup lang="ts">
import { Alert, Button, Checkbox, DatePicker, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Space } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import MaterialPreview from '#/shared/ui/MaterialPreview.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { useDatePickerEscape } from '#/shared/ui/popupEscape';
import type { Application, Schemas } from './api';
import type { Picture } from './material-preview';

defineProps<{
  reviewing?: Application;
  manual?: Schemas['ManualInput'];
  pictures: Picture[];
  previous: boolean;
  next: boolean;
  locked: boolean;
  busy: boolean;
  saving: boolean;
  writeError: string;
  activeError?: string;
  uncertain: boolean;
}>();
const autoNext = defineModel<boolean>('autoNext', { required: true });
const expiry = defineModel<string>('expiry');
const emit = defineEmits<{
  close: [];
  move: [step: number];
  review: [decision: Schemas['ReviewInput']['decision']];
  download: [id: string, size?: number];
  retry: [];
}>();
const { t, te } = useI18n();
const { onOpenChange: onExpiryOpenChange, ...expiryKeys } = useDatePickerEscape();
const errorText = useErrorText();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
</script>

<template>
  <Drawer
    :open="!!reviewing"
    :width="760"
    :title="t('page.verification.reviewTitle')"
    :closable="!locked"
    :keyboard="!locked"
    :mask-closable="false"
    @close="emit('close')"
  >
    <p v-if="reviewing && busy && !manual" role="status">{{ t('page.common.loading') }}</p>
    <div v-if="reviewing && manual" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Checkbox v-model:checked="autoNext" :disabled="locked">{{ t('page.moderation.autoNext') }}</Checkbox>
        <Space>
          <Button size="small" :disabled="locked || !previous" @click="emit('move', -1)">{{ t('page.moderation.previous') }}</Button>
          <Button size="small" :disabled="locked || !next" @click="emit('move', 1)">{{ t('page.moderation.next') }}</Button>
        </Space>
      </div>
      <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
        <DescriptionsItem :label="t('page.verification.studentId')">
          {{ manual.student_id }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.name')">
          {{ manual.name }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.department')">
          {{ manual.department || t('page.common.notProvided') }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.email')">
          {{ manual.email || t('page.common.notProvided') }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.materialType')">
          {{ label(`page.verification.materialTypes.${manual.material_type}`) }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.study')">
          {{ label(`page.verification.stages.${reviewing.stage}`) }} ·
          {{ label(`page.verification.kinds.${reviewing.kind}`) }}
        </DescriptionsItem>
      </Descriptions>
      <div class="flex flex-col gap-3">
        <MaterialPreview
          v-for="(picture, index) in pictures"
          :key="picture.id"
          :content-type="picture.type"
          :label="t('page.verification.material', { index: index + 1 })"
          :size="picture.size"
          :too-large="picture.tooLarge"
          :url="picture.url"
        >
          <template #download>
            <Button :loading="busy" :disabled="locked" @click="emit('download', picture.id, picture.size)">{{ t('page.resources.downloadFile') }}</Button>
          </template>
        </MaterialPreview>
      </div>
      <Form layout="vertical">
        <FormItem
          v-if="reviewing.kind === 'newcomer'"
          v-bind="expiryKeys"
          :label="t('page.verification.expiryOverride')"
          :extra="t('page.verification.expiryOverrideHint')"
          html-for="verificationview-field-14"
        >
          <DatePicker
            id="verificationview-field-14"
            v-model:value="expiry"
            show-time
            value-format="YYYY-MM-DDTHH:mm:ssZ"
            :disabled="locked"
            @open-change="onExpiryOpenChange"
          />
        </FormItem>
      </Form>
      <Space wrap>
        <Button
          type="primary"
          :loading="saving"
          :disabled="locked"
          @click="emit('review', 'approve')"
        >
          {{ t('page.verification.approve') }}
        </Button>
        <Button
          :disabled="locked"
          @click="emit('review', 'supplement')"
        >
          {{ t('page.verification.supplement') }}
        </Button>
        <Button
          danger
          :disabled="locked"
          @click="emit('review', 'reject')"
        >
          {{ t('page.verification.reject') }}
        </Button>
      </Space>
      <MutationAlert
        :busy="saving"
        :error="writeError"
        :uncertain="uncertain"
        @retry="emit('retry')"
      />
      <Alert
        v-if="activeError"
        type="error"
        show-icon
        role="alert"
        :message="errorText(activeError)"
      />
    </div>
  </Drawer>
</template>
