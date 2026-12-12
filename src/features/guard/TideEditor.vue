<script setup lang="ts">
import NumberChange from '#/shared/ui/NumberChange.vue';
import type { components } from '@stuhelper/sdk/generated/guard';

import { computed, useId, watch } from 'vue';

import { useI18n } from 'vue-i18n';

import { useDateTimeInput } from '#/shared/date-time-input';
import { useFormat } from '#/shared/format';

import { GUARD_TIDE_MODES, GUARD_TIDE_MULTIPLIER_BOUNDS } from './constraints';

type Category = components['schemas']['ReadingCategory'];
type Tide = components['schemas']['TidePolicy'];

const props = defineProps<{ active?: Tide[]; category: Category; disabled?: boolean; modelValue: Tide[] }>();
const emit = defineEmits<{ 'update:modelValue': [Tide[]]; validity: [boolean] }>();
const { t } = useI18n();
const { fromInstant, toInstant, zone } = useDateTimeInput();
const format = useFormat();
const id = useId();
const bounds = GUARD_TIDE_MULTIPLIER_BOUNDS;
const modes = GUARD_TIDE_MODES;
const selected = computed(() => props.modelValue.find((item) => item.category === props.category));
const localDates = [
  { key: 'start_at', label: 'page.accessGuard.tideStart' },
  { key: 'end_at', label: 'page.accessGuard.tideEnd' },
] as const;

function isInstant(value: string | undefined): value is string {
  return !!value && /(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
}

function localTime(value: string | undefined) {
  return isInstant(value) ? fromInstant(value) ?? '' : value ?? '';
}

function validMultiplier(tide: Tide) {
  return tide.mode === 'normal' ? tide.multiplier === 1 : Number.isInteger(tide.multiplier)
    && tide.multiplier >= bounds.minimum && tide.multiplier <= bounds.maximum;
}

function dateIssue(tide: Tide) {
  if (tide.mode === 'normal') return undefined;
  if (!tide.start_at || !tide.end_at) return 'page.accessGuard.tideRequired';
  if (!isInstant(tide.start_at) || !isInstant(tide.end_at)) return 'page.common.invalidWallTime';
  if (Date.parse(tide.start_at) >= Date.parse(tide.end_at)) return 'page.accessGuard.tideOrder';
}

const issue = computed(() => selected.value ? dateIssue(selected.value) : undefined);
const valid = computed(() => props.modelValue.every((item) => validMultiplier(item) && !dateIssue(item)));
watch(valid, (value) => emit('validity', value), { immediate: true });

function update(next: Tide) {
  if (props.disabled) return;
  emit('update:modelValue', props.modelValue.map((item) => item.category === next.category ? next : item));
}

function changeMode(tide: Tide, event: Event) {
  const raw = (event.currentTarget as HTMLSelectElement).value;
  const mode = modes.find((candidate) => candidate === raw);
  if (!mode) return;
  update(mode === 'normal' ? { category: tide.category, mode, multiplier: 1 } : { ...tide, mode });
}

function changeMultiplier(tide: Tide, event: Event) {
  if (tide.mode === 'normal') return;
  update({ ...tide, multiplier: (event.currentTarget as HTMLInputElement).valueAsNumber });
}

function changeDate(tide: Tide, field: 'end_at' | 'start_at', event: Event) {
  const value = (event.currentTarget as HTMLInputElement).value;
  const wall = value.length === 16 ? `${value}:00` : value;
  // A repeated fall-back time can label two instants. Keep the stored one if unchanged.
  if (wall === localTime(tide[field])) return;
  update({ ...tide, [field]: wall ? toInstant(wall) ?? wall : undefined });
}
</script>

<template>
  <fieldset v-if="selected" class="grid min-w-0 gap-3 rounded border p-4" :disabled="disabled">
    <legend class="px-1 font-medium">{{ t('page.accessGuard.tideHeading') }}</legend>
    <div class="grid min-w-0 gap-4 sm:grid-cols-2">
      <div class="grid min-w-0 gap-1">
        <label :for="`${id}-mode`">{{ t('page.accessGuard.tideMode') }}</label>
        <select
          :id="`${id}-mode`"
          :value="selected.mode"
          class="ant-input w-full disabled:cursor-not-allowed disabled:opacity-60"
          @change="changeMode(selected, $event)"
        >
          <option v-for="mode in modes" :key="mode" :value="mode">{{ t(`page.accessGuard.tide.${mode}`) }}</option>
        </select>
      </div>
      <div class="grid min-w-0 gap-1">
        <label :for="`${id}-multiplier`">{{ t('page.accessGuard.multiplier') }}</label>
        <input
          :id="`${id}-multiplier`"
          :value="Number.isFinite(selected.multiplier) ? selected.multiplier : ''"
          type="number"
          :min="bounds.minimum"
          :max="bounds.maximum"
          step="1"
          :disabled="selected.mode === 'normal'"
          :aria-invalid="!validMultiplier(selected)"
          :aria-describedby="!validMultiplier(selected) ? `${id}-multiplier-error` : `${id}-multiplier-change`"
          class="ant-input w-full disabled:cursor-not-allowed disabled:opacity-60"
          @input="changeMultiplier(selected, $event)"
        />
        <NumberChange
          v-if="active && validMultiplier(selected)"
          :id="`${id}-multiplier-change`"
          :before="active.find(item => item.category === category)?.multiplier"
          :after="selected.multiplier"
        />
        <p v-if="!validMultiplier(selected)" :id="`${id}-multiplier-error`" class="text-destructive text-sm">
          {{ t('page.accessGuard.integerRange', { min: format.number(bounds.minimum), max: format.number(bounds.maximum) }) }}
        </p>
      </div>
    </div>
    <template v-if="selected.mode !== 'normal'">
      <p :id="`${id}-timezone`" class="text-muted-foreground text-sm">{{ t('page.common.timeZoneInput', { zone }) }}</p>
      <div class="grid min-w-0 gap-4 sm:grid-cols-2">
        <div v-for="field in localDates" :key="field.key" class="grid min-w-0 gap-1">
          <label :for="`${id}-${field.key}`">{{ t(field.label) }}</label>
          <input
            :id="`${id}-${field.key}`"
            :value="localTime(selected[field.key])"
            type="datetime-local"
            step="1"
            :aria-invalid="!!issue"
            :aria-describedby="issue ? `${id}-timezone ${id}-dates-error` : `${id}-timezone`"
            class="ant-input w-full disabled:cursor-not-allowed disabled:opacity-60"
            @input="changeDate(selected, field.key, $event)"
          />
        </div>
      </div>
      <p v-if="issue" :id="`${id}-dates-error`" class="text-destructive text-sm">{{ t(issue, { zone }) }}</p>
    </template>
  </fieldset>
</template>
