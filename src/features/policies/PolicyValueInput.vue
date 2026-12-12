<script setup lang="ts">
import type { PolicyDescriptor } from './api';
import { Input, Select, Switch } from 'ant-design-vue';
import { computed, ref, useId } from 'vue';
import { useI18n } from 'vue-i18n';
import NumericDraft from '#/shared/ui/NumericDraft.vue';
import { BYTE_FACTORS, DURATION_FACTORS, pickByteUnit, pickDurationUnit } from './api';

const props = defineProps<{ desc: PolicyDescriptor; current: unknown; error: string }>();
const draft = defineModel<unknown>();
const { t } = useI18n();
const errorId = useId();
const initial = typeof props.current === 'number' ? props.current : 0;
const unit = ref<string>(props.desc.value_type === 'bytes' ? pickByteUnit(initial) : pickDurationUnit(initial));
const units = computed<Record<string, number>>(() => {
  if (props.desc.value_type === 'bytes') return BYTE_FACTORS;
  if (props.desc.value_type === 'duration_seconds') return DURATION_FACTORS;
  return {};
});
const factor = computed(() => units.value[unit.value] ?? 1);
function scaled(value: unknown) {
  return typeof value === 'number' ? value / factor.value : undefined;
}
function updateNumber(value: number | null) {
  draft.value = value === null ? null : value * factor.value;
}

const arrayText = computed(() => Array.isArray(draft.value) ? draft.value.join(', ') : String(draft.value ?? ''));
function updateArray(raw: string) {
  const values = raw.trim() ? raw.split(',').map(item => item.trim()) : [];
  draft.value = values.every(value => /^-?\d+$/u.test(value) && Number.isSafeInteger(Number(value))) ? values.map(Number) : raw;
}
</script>

<template>
  <div class="flex min-w-0 flex-wrap items-start gap-2">
    <Switch
      v-if="desc.value_type === 'bool'"
      :checked="Boolean(draft)"
      :aria-label="desc.key"
      @change="draft = Boolean($event)"
    />
    <Select
      v-else-if="desc.value_type === 'enum'"
      :value="String(draft ?? '')"
      class="w-52 max-w-full"
      :aria-label="desc.key"
      :options="(desc.enum_values ?? []).map((v) => ({ label: v, value: v }))"
      @change="draft = String($event)"
    />
    <template v-else-if="['duration_seconds', 'bytes', 'int'].includes(desc.value_type)">
      <NumericDraft
        :before="scaled(current)"
        :value="scaled(draft)"
        :minimum="scaled(desc.min)"
        :maximum="scaled(desc.max)"
        :invalid="!!error"
        :decimal="factor !== 1"
        :aria-label="desc.key"
        class="w-36 max-w-full"
        @update:value="updateNumber"
      />
      <Select
        v-if="desc.value_type !== 'int'"
        v-model:value="unit"
        class="w-24"
        :aria-label="t('policyCenter.unitLabel')"
        :options="Object.keys(units).map(value => ({ value, label: value }))"
      />
      <span v-if="factor !== 1 && typeof draft === 'number'" dir="ltr" class="text-xs text-muted-foreground">
        {{ `= ${draft} ${desc.value_type === 'bytes' ? 'B' : 's'}` }}
      </span>
    </template>
    <Input
      v-else-if="desc.value_type === 'int_array'"
      :value="arrayText"
      :aria-label="desc.key"
      :aria-invalid="!!error"
      :aria-describedby="error ? errorId : undefined"
      class="w-64 max-w-full"
      @update:value="updateArray"
    />
    <Input
      v-else
      :value="String(draft ?? '')"
      :aria-label="desc.key"
      class="w-64 max-w-full"
      @update:value="draft = $event"
    />
    <span v-if="desc.min !== undefined || desc.max !== undefined" class="text-xs text-muted-foreground">
      {{ t('policyCenter.boundsHint', { min: scaled(desc.min) ?? '-∞', max: scaled(desc.max) ?? '∞' }) }}
    </span>
    <span v-if="error && desc.value_type === 'int_array'" :id="errorId" role="status" class="text-destructive text-xs">{{ error }}</span>
  </div>
</template>
