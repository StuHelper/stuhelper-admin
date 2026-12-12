<script setup lang="ts">
import { Input } from 'ant-design-vue';
import { useId } from 'vue';
import { useI18n } from 'vue-i18n';
import NumberChange from './NumberChange.vue';

// Currency and capacity editors keep decimal text until the domain parser validates it.
defineOptions({ inheritAttrs: false });
defineProps<{ before?: string; value: string; invalid: boolean }>();
const emit = defineEmits<{ 'update:value': [value: string] }>();
const hint = useId();
const { t } = useI18n();
</script>

<template>
  <div class="min-w-0 flex-1">
    <Input
      v-bind="$attrs"
      :value="value"
      :aria-invalid="invalid"
      :aria-describedby="invalid || before !== value ? hint : undefined"
      @update:value="emit('update:value', $event)"
    />
    <span v-if="invalid" :id="hint" role="status" class="text-destructive mt-1 block text-xs">{{ t('page.errors.invalid_input') }}</span>
    <NumberChange v-else :id="hint" :before="before" :after="value" />
  </div>
</template>
