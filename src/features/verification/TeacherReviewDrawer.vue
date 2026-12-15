<script setup lang="ts">
import { Alert, Button, Checkbox, DatePicker, Descriptions, DescriptionsItem, Drawer, Form, FormItem, Select, Space } from 'ant-design-vue';
import { useI18n } from 'vue-i18n';
import type { CatalogObject } from '#/features/academic/api';
import type { ActionState } from '#/shared/composables/async';
import MaterialPreview from '#/shared/ui/MaterialPreview.vue';
import { useErrorText } from '#/shared/ui/messages';
import MutationAlert from '#/shared/ui/MutationAlert.vue';
import { stopExpandedSelectEscape, useDatePickerEscape } from '#/shared/ui/popupEscape';
import type { Application, Schemas, TeacherForm } from './api';
import type { Picture } from './material-preview';

defineProps<{
  reviewing?: Application;
  form?: TeacherForm;
  pictures: Picture[];
  schoolName: (id: string) => string;
  disclosureText: (disclosures: readonly string[]) => string;
  previous: boolean;
  next: boolean;
  locked: boolean;
  busy: boolean;
  teacherOptions: CatalogObject[];
  searching: boolean;
  write: ActionState;
  activeError?: string;
}>();
const autoNext = defineModel<boolean>('autoNext', { required: true });
const expiry = defineModel<string>('expiry');
const teacherIds = defineModel<string[]>('teacherIds', { required: true });
const emit = defineEmits<{
  close: [];
  move: [step: number];
  review: [decision: Schemas['TeacherReviewInput']['decision']];
  download: [id: string, size?: number];
  search: [query: string];
  retry: [];
}>();
const { t } = useI18n();
const { onOpenChange: onExpiryOpenChange, ...expiryKeys } = useDatePickerEscape();
const errorText = useErrorText();
</script>

<template>
  <Drawer
    :open="!!reviewing"
    :width="760"
    :title="t('page.teacherVerification.reviewTitle')"
    :closable="!locked"
    :keyboard="!locked"
    :mask-closable="false"
    @close="emit('close')"
  >
    <p v-if="reviewing && busy && !form" role="status">{{ t('page.common.loading') }}</p>
    <div v-if="reviewing && form" class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <Checkbox v-model:checked="autoNext" :disabled="locked">{{ t('page.moderation.autoNext') }}</Checkbox>
        <Space>
          <Button size="small" :disabled="locked || !previous" @click="emit('move', -1)">{{ t('page.moderation.previous') }}</Button>
          <Button size="small" :disabled="locked || !next" @click="emit('move', 1)">{{ t('page.moderation.next') }}</Button>
        </Space>
      </div>
      <Descriptions :column="{ xs: 1, sm: 2 }" size="small" bordered>
        <DescriptionsItem :label="t('page.common.school')">
          {{ schoolName(reviewing.school_id) }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.name')">
          {{ form.name }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.teacherVerification.organization')">
          {{ form.organization }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.teacherVerification.gender')">
          {{ form.gender || t('page.common.notProvided') }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.email')">
          {{ form.email }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.verification.materialType')">
          {{ form.material_type }}
        </DescriptionsItem>
        <DescriptionsItem :label="t('page.teacherVerification.public')">
          {{ disclosureText(form.disclosures) }}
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
          :label="t('page.teacherVerification.profiles')"
          :extra="t('page.teacherVerification.profilesHint')"
          html-for="teacher-profiles"
        >
          <Select
            id="teacher-profiles"
            v-model:value="teacherIds"
            mode="multiple"
            show-search
            :filter-option="false"
            :loading="searching"
            :disabled="locked"
            :options="
              teacherOptions.map((item) => ({ value: item.id, label: item.name }))
            "
            :not-found-content="t('page.teacherVerification.noTeachers')"
            @search="emit('search', $event)"
            @keydown.esc="stopExpandedSelectEscape"
          />
        </FormItem>
        <FormItem
          v-bind="expiryKeys"
          :label="t('page.verification.expiresAt')"
          :extra="t('page.teacherVerification.expiryHint')"
          html-for="teacher-expiry"
        >
          <DatePicker
            id="teacher-expiry"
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
          :loading="write.busy.value"
          :disabled="locked || teacherIds.length === 0"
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
        :busy="write.busy.value"
        :error="write.error.value"
        :uncertain="write.uncertain.value"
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
