<script setup lang="ts">
import type { components } from '#/api/guard.gen';

import { computed, useId } from 'vue';

import { useI18n } from '@vben/locales';

import contract from '../../../../../contracts/guard.openapi.json';

type Category = components['schemas']['ReadingCategory'];
type Action = components['schemas']['LevelCategoryPolicy'];
type Disposition = components['schemas']['Disposition'];

const props = defineProps<{ category: Category; disabled?: boolean; modelValue: Action[] }>();
const emit = defineEmits<{ 'update:modelValue': [Action[]] }>();
const { t } = useI18n();
const id = useId();
const dispositions = contract.components.schemas.Disposition.enum as Disposition[];
const selected = computed(() => props.modelValue.filter((item) => item.category === props.category)
  .toSorted((a, b) => a.level - b.level));

function choices(level: number) {
  return dispositions.filter((action) => action !== 'captcha' || (level >= 1 && level <= 3));
}

function change(level: number, event: Event) {
  const value = (event.currentTarget as HTMLSelectElement).value;
  const action = choices(level).find((choice) => choice === value);
  if (!action || props.disabled) return;
  emit('update:modelValue', props.modelValue.map((item) => item.category === props.category && item.level === level
    ? { ...item, action }
    : item));
}
</script>

<template>
  <fieldset class="grid min-w-0 gap-3 rounded border p-4" :disabled="disabled">
    <legend class="px-1 font-medium">{{ t('page.accessGuard.actionsHeading') }}</legend>
    <div class="grid min-w-0 gap-4 sm:grid-cols-2">
      <div v-for="item in selected" :key="item.level" class="grid min-w-0 gap-1">
        <label :for="`${id}-${item.level}`">{{ t(`page.accessGuard.level.L${item.level}`) }}</label>
        <select
          :id="`${id}-${item.level}`"
          :value="item.action"
          class="ant-input w-full disabled:cursor-not-allowed disabled:opacity-60"
          @change="change(item.level, $event)"
        >
          <option v-for="action in choices(item.level)" :key="action" :value="action">{{ t(`page.accessGuard.action.${action}`) }}</option>
        </select>
      </div>
    </div>
  </fieldset>
</template>
