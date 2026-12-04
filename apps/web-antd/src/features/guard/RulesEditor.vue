<script setup lang="ts">
import type { components } from '#/api/guard.gen';

import { computed, useId, watchEffect } from 'vue';

import { useI18n } from '@vben/locales';

import { useFormat } from '#/shared/format';

import contract from '../../../../../contracts/guard.openapi.json';

type Calculation = components['schemas']['ThresholdCalculation'];
type Rules = components['schemas']['RulesConfiguration']['rules'];
type Rule = Rules[number];
type Threshold = Rule['thresholds'][number];

const props = defineProps<{
  activeRules?: Rules;
  category: Rule['category'];
  disabled?: boolean;
  modelValue: Rules;
  thresholds?: Calculation[];
}>();
const emit = defineEmits<{
  'update:modelValue': [rules: Rules];
  validity: [valid: boolean];
}>();

const { t } = useI18n();
const format = useFormat();
const inputId = useId();
const schemas = contract.components.schemas;
const modes = schemas.RuleMode.enum as Rule['mode'][];
const sources = schemas.ThresholdSource.enum as Threshold['source'][];
const inputClass = 'ant-input w-full disabled:cursor-not-allowed disabled:opacity-60';
const { maximum: maxThreshold, minimum: minThreshold } = schemas.ThresholdConfig.properties.manual_value;
const maxReason = schemas.ThresholdConfig.properties.manual_reason.maxLength;
const visible = computed(() => {
  const observations = props.thresholds?.filter(({ key }) => key.category === props.category) ?? [];
  return props.modelValue.filter(({ category }) => category === props.category).map((rule) => {
    const activeRule = props.activeRules?.find((current) => current.category === rule.category && current.rule === rule.rule);
    return {
      rule,
      activeMode: activeRule?.mode,
      windows: rule.thresholds.map((threshold) => ({
        threshold,
        active: activeRule?.thresholds.find((current) => current.window_seconds === threshold.window_seconds),
        readings: observations.filter(({ key }) => key.rule === rule.rule && key.window_seconds === threshold.window_seconds)
          .toSorted((left, right) => Number(left.tide) - Number(right.tide)),
      })),
    };
  });
});

function validNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minThreshold && value <= maxThreshold;
}

function validBounds(threshold: Threshold) {
  return validNumber(threshold.auto_min) && validNumber(threshold.auto_max) && threshold.auto_min <= threshold.auto_max;
}

function validReason(value?: string) {
  return !!value?.trim() && [...value].length <= maxReason;
}

watchEffect(() => {
  emit('validity', props.modelValue.every(({ thresholds }) => thresholds.every((threshold) =>
    validBounds(threshold) && (threshold.source === 'automatic' || (validNumber(threshold.manual_value) && validReason(threshold.manual_reason))),
  )));
});

function replaceRule(rule: Rule, update: Partial<Rule>) {
  if (props.disabled) return;
  emit('update:modelValue', props.modelValue.map((current) => current.category === rule.category && current.rule === rule.rule
    ? { ...current, ...update }
    : current));
}

function changeMode(rule: Rule, event: Event) {
  const mode = (event.target as HTMLSelectElement).value as Rule['mode'];
  if (modes.includes(mode)) replaceRule(rule, { mode });
}

function changeThreshold(rule: Rule, threshold: Threshold, update: Partial<Threshold>) {
  const next = { ...threshold, ...update };
  if (next.source === 'automatic') {
    delete next.manual_reason;
    delete next.manual_value;
  }
  replaceRule(rule, { thresholds: rule.thresholds.map((current) => current.window_seconds === threshold.window_seconds ? next : current) });
}

function changeSource(rule: Rule, threshold: Threshold, event: Event) {
  const source = (event.target as HTMLSelectElement).value as Threshold['source'];
  if (sources.includes(source)) changeThreshold(rule, threshold, { source });
}

function changeNumber(rule: Rule, threshold: Threshold, key: 'auto_max' | 'auto_min' | 'manual_value', event: Event) {
  const value = (event.target as HTMLInputElement).valueAsNumber;
  changeThreshold(rule, threshold, { [key]: Number.isNaN(value) ? 0 : value });
}

function formatThreshold(rule: Rule, value: number) {
  const display = format.value.number(value);
  return rule.rule === 'download_bytes' ? t('page.accessGuard.rules.resultBytes', { value: display }) : display;
}

function fieldId(rule: Rule, field: string, window?: number) {
  return `${inputId}-${rule.category}-${rule.rule}-${field}${window === undefined ? '' : `-${window}`}`;
}
</script>

<template>
  <section class="grid min-w-0 gap-4" :aria-label="t('page.accessGuard.rulesHeading')">
    <p v-if="visible.length === 0">{{ t('page.accessGuard.rules.empty') }}</p>
    <article v-for="{ activeMode, rule, windows } in visible" :key="rule.rule" class="grid min-w-0 gap-3 rounded-md border p-3">
      <h3 class="font-medium">{{ t(`page.accessGuard.rule.${rule.rule}`) }}</h3>
      <p v-if="activeMode && activeMode !== rule.mode">
        {{ t('page.accessGuard.rules.activeMode', { mode: t(`page.accessGuard.mode.${activeMode}`) }) }}
      </p>
      <div class="grid min-w-0 gap-1 md:max-w-sm">
        <label :for="fieldId(rule, 'mode')">{{ t('page.accessGuard.rules.state', { rule: t(`page.accessGuard.rule.${rule.rule}`) }) }}</label>
        <select :id="fieldId(rule, 'mode')" :class="inputClass" :value="rule.mode" :disabled="disabled" @change="changeMode(rule, $event)">
          <option v-for="mode in modes" :key="mode" :value="mode">{{ t(`page.accessGuard.mode.${mode}`) }}</option>
        </select>
      </div>
      <div v-if="windows.length > 0" class="grid min-w-0 gap-3">
        <h4 class="font-medium">{{ t('page.accessGuard.rules.windows') }}</h4>
        <fieldset v-for="{ active, readings, threshold } in windows" :key="threshold.window_seconds" class="grid min-w-0 gap-3 rounded-md border px-3 pb-3" :disabled="disabled">
          <legend class="w-auto px-1 text-sm font-medium">
            {{ rule.rule === 'download_connections' ? t('page.accessGuard.rules.windowInstant') : t('page.accessGuard.rules.window', { seconds: format.number(threshold.window_seconds) }) }}
          </legend>
          <div class="grid min-w-0 gap-1 md:max-w-sm">
            <label :for="fieldId(rule, 'source', threshold.window_seconds)">{{ t('page.accessGuard.rules.source') }}</label>
            <select
              :id="fieldId(rule, 'source', threshold.window_seconds)"
              :class="inputClass"
              :value="threshold.source"
              :disabled="disabled"
              @change="changeSource(rule, threshold, $event)"
            >
              <option v-for="source in sources" :key="source" :value="source">{{ t(`page.accessGuard.rules.${source}`) }}</option>
            </select>
          </div>
          <div v-if="threshold.source === 'manual'" class="grid min-w-0 gap-3 sm:grid-cols-2">
            <div class="grid min-w-0 gap-1 self-start">
              <label :for="fieldId(rule, 'manual-value', threshold.window_seconds)">{{ t(rule.rule === 'download_bytes' ? 'page.accessGuard.rules.valueBytes' : 'page.accessGuard.rules.value') }}</label>
              <input
                :id="fieldId(rule, 'manual-value', threshold.window_seconds)"
                :class="inputClass"
                type="number"
                :min="minThreshold"
                :max="maxThreshold"
                step="1"
                :value="threshold.manual_value || ''"
                :aria-invalid="!validNumber(threshold.manual_value)"
                :disabled="disabled"
                @input="changeNumber(rule, threshold, 'manual_value', $event)"
              />
              <p v-if="!validNumber(threshold.manual_value)" class="text-sm text-destructive">{{ t('page.accessGuard.rules.numericError', { min: format.number(minThreshold), max: format.number(maxThreshold) }) }}</p>
            </div>
            <div class="grid min-w-0 gap-1">
              <label :for="fieldId(rule, 'reason', threshold.window_seconds)">{{ t('page.accessGuard.rules.reason') }}</label>
              <textarea
                :id="fieldId(rule, 'reason', threshold.window_seconds)"
                :class="inputClass"
                rows="2"
                :value="threshold.manual_reason ?? ''"
                :aria-invalid="!validReason(threshold.manual_reason)"
                :disabled="disabled"
                @input="changeThreshold(rule, threshold, { manual_reason: ($event.target as HTMLTextAreaElement).value })"
              ></textarea>
              <p v-if="!validReason(threshold.manual_reason)" class="text-sm text-destructive">{{ t('page.accessGuard.rules.reasonError', { limit: format.number(maxReason) }) }}</p>
            </div>
          </div>
          <div v-else class="grid min-w-0 gap-3 sm:grid-cols-2">
            <div v-for="key in ['auto_min', 'auto_max'] as const" :key="key" class="grid min-w-0 gap-1">
              <label :for="fieldId(rule, key, threshold.window_seconds)">{{ t(`page.accessGuard.rules.${key === 'auto_min' ? 'lower' : 'upper'}`) }}</label>
              <input
                :id="fieldId(rule, key, threshold.window_seconds)"
                :class="inputClass"
                type="number"
                :min="minThreshold"
                :max="maxThreshold"
                step="1"
                :value="threshold[key] || ''"
                :aria-invalid="!validBounds(threshold)"
                :disabled="disabled"
                @input="changeNumber(rule, threshold, key, $event)"
              />
            </div>
            <p v-if="!validBounds(threshold)" class="text-sm text-destructive sm:col-span-2">{{ t('page.accessGuard.rules.boundsError', { min: format.number(minThreshold), max: format.number(maxThreshold) }) }}</p>
          </div>
          <div v-if="active" class="grid min-w-0 gap-2 rounded-md bg-muted p-3">
            <p>{{ t('page.accessGuard.rules.activeSource', { source: t(`page.accessGuard.rules.${active.source}`) }) }}</p>
            <dl v-if="active.source === 'manual' && typeof active.manual_value === 'number'" class="grid gap-1">
              <dt>{{ t('page.accessGuard.rules.effective') }}</dt>
              <dd class="font-medium">{{ formatThreshold(rule, active.manual_value) }}</dd>
            </dl>
            <div v-else-if="readings.length === 0">
              <p>{{ t('page.accessGuard.rules.noValue') }}</p>
              <dl class="grid gap-1">
                <dt>{{ t('page.accessGuard.rules.effective') }}</dt>
                <dd class="font-medium">{{ formatThreshold(rule, active.auto_min) }}</dd>
              </dl>
            </div>
            <div v-else class="grid min-w-0 gap-3 sm:grid-cols-2">
              <div v-for="item in readings" :key="String(item.tide)" class="min-w-0 break-words">
                <p class="font-medium">{{ t(item.tide ? 'page.accessGuard.rules.tidePeriod' : 'page.accessGuard.rules.regularPeriod') }}</p>
                <p v-if="item.status === 'insufficient_samples'" class="text-muted-foreground">{{ t('page.accessGuard.rules.insufficient') }}</p>
                <dl class="grid grid-cols-2 gap-x-3 gap-y-1">
                  <dt>{{ t('page.accessGuard.rules.effective') }}</dt>
                  <dd class="font-medium">{{ formatThreshold(rule, item.value) }}</dd>
                  <dt>{{ t('page.accessGuard.rules.method') }}</dt>
                  <dd>{{ item.method === 'p95_times_1_20' ? t('page.accessGuard.rules.methodP95') : item.method }}</dd>
                  <dt>{{ t('page.accessGuard.rules.sampleRange') }}</dt>
                  <dd>{{ t('page.accessGuard.rules.sampleTimeRange', { start: format.dateTime(item.sample_start_at), end: format.dateTime(item.sample_end_at) }) }}</dd>
                  <dt>{{ t('page.accessGuard.rules.sampleCount') }}</dt>
                  <dd>{{ format.number(item.sample_count) }}</dd>
                  <template v-if="typeof item.quantile_value === 'number'">
                    <dt>{{ t('page.accessGuard.rules.percentile') }}</dt>
                    <dd>{{ formatThreshold(rule, item.quantile_value) }}</dd>
                  </template>
                  <dt>{{ t('page.accessGuard.rules.calculated') }}</dt>
                  <dd><time :datetime="item.calculated_at">{{ format.dateTime(item.calculated_at) }}</time></dd>
                </dl>
              </div>
            </div>
          </div>
        </fieldset>
      </div>
    </article>
  </section>
</template>
