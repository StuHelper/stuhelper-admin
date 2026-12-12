<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Alert, Button, Checkbox, Modal } from 'ant-design-vue';
import type { LoadStatus } from '#/shared/composables/async';
import { useFormat } from '#/shared/format';
import LoadState from '#/shared/ui/LoadState.vue';
import { documentLocales, type DocumentLocale, type Preview, type ValidationIssue } from './api';
import DocumentPreview from './DocumentPreview.vue';
import DocumentValidation from './DocumentValidation.vue';

const props = defineProps<{
  dialog?: 'archive' | 'delete' | 'preview' | 'publish';
  version?: string;
  help: boolean;
  effectiveDate?: string;
  publicationChanged: boolean;
  previewIssues: ValidationIssue[];
  status: LoadStatus;
  error: string;
  dialogPreview?: Pick<Preview, 'html' | 'digest' | 'locale'>;
}>();
const requireReread = defineModel<boolean>('requireReread', { required: true });
const publicationLocale = defineModel<DocumentLocale>('publicationLocale', { required: true });
const emit = defineEmits<{ retry: []; cancel: []; confirm: [] }>();
const { t, locale } = useI18n();
const format = useFormat();
const languageNames = computed(() => new Intl.DisplayNames([locale.value], { type: 'language' }));
const caption = (key: string, values?: Record<string, string>) => t(`page.legal.documents.${key}`, values ?? {});
const dialogTitle = computed(() => {
  if (!props.dialog) return '';
  return caption(`${props.dialog}Title`, { version: props.version ?? '' });
});
</script>

<template>
  <Modal
    :open="!!dialog"
    :title="dialogTitle"
    :width="800"
    :mask-closable="false"
    @cancel="emit('cancel')"
  >
    <template v-if="dialog === 'preview' || dialog === 'publish'">
      <p v-if="dialog === 'publish' && effectiveDate" class="mb-4">
        {{ caption('publishHint', { date: format.calendarDate(effectiveDate) }) }}
      </p>
      <Checkbox
        v-if="dialog === 'publish' && help"
        v-model:checked="requireReread"
        class="mb-4"
      >
        {{ t('siteDocuments.requireReread') }}
      </Checkbox>
      <Alert
        v-if="publicationChanged"
        class="mb-4"
        type="warning"
        show-icon
        role="alert"
        :message="caption('publicationChanged')"
      />
      <DocumentValidation v-if="previewIssues.length > 0" :issues="previewIssues" />
      <LoadState v-else :status="status" :error="error" @retry="emit('retry')">
        <div v-if="dialog === 'publish' && effectiveDate" class="mb-3 flex flex-wrap items-center gap-2">
          <label for="legal-publication-locale">{{ t('siteDocuments.language') }}</label>
          <select id="legal-publication-locale" v-model="publicationLocale" class="ant-input max-w-full sm:w-72">
            <option v-for="locale in documentLocales" :key="locale" :value="locale">
              {{ languageNames.of(locale) }}
            </option>
          </select>
        </div>
        <DocumentPreview v-if="dialogPreview" :html="dialogPreview.html" :digest="dialogPreview.digest" :locale="dialogPreview.locale" />
      </LoadState>
    </template>
    <p v-else-if="dialog">{{ caption(`${dialog}Hint`) }}</p>
    <template #footer>
      <div class="flex flex-wrap justify-end gap-2">
        <Button @click="emit('cancel')">{{ t('page.common.cancel') }}</Button>
        <Button
          v-if="dialog && dialog !== 'preview'"
          type="primary"
          :danger="dialog === 'archive' || dialog === 'delete'"
          :disabled="dialog === 'publish' && !dialogPreview"
          @click="emit('confirm')"
        >
          {{ dialog === 'publish' ? caption('confirmPublish') : t('page.common.confirm') }}
        </Button>
      </div>
    </template>
  </Modal>
</template>
