<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useMediaQuery } from '@vueuse/core';
import { Button, Card, DatePicker, Form, FormItem, Select } from 'ant-design-vue';
import { useDateTimeInput, wallTimeFormat } from '#/shared/date-time-input';
import { communityKinds } from './communityKinds';
import { violationCategories } from './violationCategories';
import type { useModerationRows } from './moderationRows';

const props = defineProps<{ mode: 'queue' | 'content'; school: string; locked: boolean; invalidRange: boolean }>();
const filters = defineModel<ReturnType<typeof useModerationRows>['filters']>('filters', { required: true });
const emit = defineEmits<{ submit: [] }>();
const { t, te } = useI18n();
const compactFilters = useMediaQuery('(max-width: 767px)');
const { zone } = useDateTimeInput();
function label(key: string) {
  return te(key) ? t(key) : (key.split('.').at(-1) ?? '');
}
const stateOptions = computed(() =>
  (props.mode === 'queue'
    ? ['waiting', 'decided', 'applied', 'failed']
    : ['pending', 'published', 'hidden', 'deleted']
  ).map((value) => ({
    value,
    label: label(props.mode === 'queue' ? `page.moderation.taskState.${value}` : `page.moderation.state.${value}`),
  })),
);
const contentKindOptions = computed(() => {
  const options = ['course', 'mentor', 'reply'].map((value) => ({
    value,
    label: t(`page.moderation.kind.${value}`),
  }));
  if (props.mode === 'queue') {
    for (const value of ['community', ...communityKinds]) {
      options.push({ value, label: t(`page.moderation.kind.${value}`) });
    }
    options.push({ value: 'teacher_homepage', label: t('page.teacherHomepage.moderation.kind') });
  }
  return options;
});
</script>

<template>
  <Card :bordered="false">
    <Form
      :layout="compactFilters ? 'vertical' : 'inline'"
      class="moderation-filters flex flex-wrap gap-y-3"
      @submit.prevent="!locked && !invalidRange && emit('submit')"
    >
      <FormItem :label="t('page.common.status')" html-for="moderationview-field-1">
        <Select
          id="moderationview-field-1"
          v-model:value="filters.state"
          class="w-full md:w-40"
          :disabled="locked"
          :options="[
            { value: '', label: t('page.common.all') },
            ...stateOptions,
          ]"
        />
      </FormItem>
      <FormItem :label="t('page.moderation.contentKind')" html-for="moderationview-field-2">
        <Select
          id="moderationview-field-2"
          v-model:value="filters.kind"
          class="w-full md:w-36"
          :disabled="locked"
          :options="[
            { value: '', label: t('page.common.all') },
            ...contentKindOptions,
          ]"
        />
      </FormItem>
      <template v-if="mode === 'queue'">
        <FormItem :label="t('page.moderation.taskType')" html-for="moderationview-field-3">
          <Select
            id="moderationview-field-3"
            v-model:value="filters.taskKind"
            class="w-full md:w-36"
            :disabled="locked"
            :options="[
              { value: '', label: t('page.common.all') },
              ...[
                'review',
                'report',
                'edit_request',
                'delete_request',
                'appeal',
              ].map((value) => ({
                value,
                label: t(`page.moderation.taskKind.${value}`),
              })),
            ]"
          />
        </FormItem>
        <FormItem :label="t('page.moderation.category')" html-for="moderationview-field-category">
          <Select
            id="moderationview-field-category"
            v-model:value="filters.category"
            class="w-full md:w-44"
            show-search
            option-filter-prop="label"
            :disabled="locked"
            :options="[
              { value: '', label: t('page.common.all') },
              ...violationCategories.map((value) => ({ value, label: t(`page.moderation.categories.${value}`) })),
            ]"
          />
        </FormItem>
        <FormItem
          :label="t('page.moderation.timeRange')"
          class="moderation-filters-wide max-w-full"
          :extra="t('page.common.timeZoneInput', { zone })"
          :help="invalidRange ? t('page.common.invalidWallTime', { zone }) : undefined"
          html-for="moderationview-field-4"
        >
          <DatePicker.RangePicker
            id="moderationview-field-4"
            v-model:value="filters.range"
            class="moderation-range w-full max-w-full md:w-auto"
            show-time
            :value-format="wallTimeFormat"
            :disabled="locked"
          />
        </FormItem>
      </template>
      <FormItem class="moderation-filters-wide">
        <Button
          type="primary"
          html-type="submit"
          :disabled="locked || !school || invalidRange"
        >
          {{ t('page.common.search') }}
        </Button>
      </FormItem>
    </Form>
  </Card>
</template>

<style scoped>
.moderation-filters-wide :deep(.ant-form-item-control),
.moderation-range :deep(.ant-picker-input) {
  min-inline-size: 0;
}

@media (max-width: 767px) {
  .moderation-filters {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
    gap: 0.75rem;
  }

  .moderation-filters > :deep(.ant-form-item) {
    min-inline-size: 0;
    margin-block-end: 0;
  }

  .moderation-filters-wide {
    grid-column: 1 / -1;
  }

  .moderation-range :deep(.ant-picker-input) {
    flex: 1 1 0;
  }
}
</style>
