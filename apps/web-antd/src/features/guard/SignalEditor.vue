<script setup lang="ts">
import type { components } from '#/api/guard.gen';

import { computed, useId, watch } from 'vue';

import { useI18n } from '@vben/locales';

import { useFormat } from '#/shared/format';

import contract from '../../../../../contracts/guard.openapi.json';

type Signal = components['schemas']['SignalPolicy'];
type Parameter = 'decay_seconds' | 'weight';

const props = defineProps<{ disabled?: boolean; modelValue: Signal[] }>();
const emit = defineEmits<{ 'update:modelValue': [Signal[]]; validity: [boolean] }>();
const { t } = useI18n();
const format = useFormat();
const id = useId();
const parameters = [
  { key: 'weight', label: 'page.accessGuard.signalWeight' },
  { key: 'decay_seconds', label: 'page.accessGuard.signalDecay' },
] as const;
const bounds = contract.components.schemas.SignalPolicy.properties;

function isValid(field: Parameter, value: number) {
  const { maximum, minimum } = bounds[field];
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

const valid = computed(() => props.modelValue.every((item) => parameters.every(({ key }) => isValid(key, item[key]))));
watch(valid, (value) => emit('validity', value), { immediate: true });

function change(rule: Signal['rule'], field: Parameter, event: Event) {
  if (props.disabled) return;
  const value = (event.currentTarget as HTMLInputElement).valueAsNumber;
  emit('update:modelValue', props.modelValue.map((item) => item.rule === rule ? { ...item, [field]: value } : item));
}
</script>

<template>
  <fieldset class="grid min-w-0 gap-4 rounded border p-4" :disabled="disabled">
    <legend class="px-1 font-medium">{{ t('page.accessGuard.signalsHeading') }}</legend>
    <div v-for="signal in modelValue" :key="signal.rule" class="grid min-w-0 gap-4 sm:grid-cols-2">
      <div v-for="field in parameters" :key="field.key" class="grid min-w-0 gap-1">
        <label :for="`${id}-${signal.rule}-${field.key}`">
          {{ t(field.label, { rule: t(`page.accessGuard.rule.${signal.rule}`) }) }}
        </label>
        <input
          :id="`${id}-${signal.rule}-${field.key}`"
          :value="Number.isFinite(signal[field.key]) ? signal[field.key] : ''"
          type="number"
          :min="bounds[field.key].minimum"
          :max="bounds[field.key].maximum"
          step="1"
          :aria-invalid="!isValid(field.key, signal[field.key])"
          :aria-describedby="!isValid(field.key, signal[field.key]) ? `${id}-${signal.rule}-${field.key}-error` : undefined"
          class="ant-input w-full disabled:cursor-not-allowed disabled:opacity-60"
          @input="change(signal.rule, field.key, $event)"
        />
        <p v-if="!isValid(field.key, signal[field.key])" :id="`${id}-${signal.rule}-${field.key}-error`" class="text-destructive text-sm">
          {{ t('page.accessGuard.integerRange', { min: format.number(bounds[field.key].minimum), max: format.number(bounds[field.key].maximum) }) }}
        </p>
      </div>
    </div>
  </fieldset>
</template>
