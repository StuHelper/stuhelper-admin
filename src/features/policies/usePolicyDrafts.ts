import { computed, reactive, watch, type Ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFormat } from '#/shared/format';
import type { PolicyDescriptor, PolicyEntry } from './api';

export function usePolicyDrafts(
  schema: Ref<PolicyDescriptor[] | undefined>,
  policies: Ref<PolicyEntry[] | undefined>,
  currentValue: (desc: PolicyDescriptor) => unknown,
) {
  const { t } = useI18n();
  const format = useFormat();
  const drafts = reactive<Record<string, unknown>>({});
  const lastServerValues = reactive<Record<string, unknown>>({});
  function resetDraftState() {
    for (const key of Object.keys(drafts)) delete drafts[key];
    for (const key of Object.keys(lastServerValues)) delete lastServerValues[key];
  }

  function syncDrafts(forceKeys?: ReadonlySet<string>) {
    for (const desc of schema.value ?? []) {
      const val = currentValue(desc);
      const prevServer = lastServerValues[desc.key];
      const hasDraft = desc.key in drafts;
      const wasClean =
        !hasDraft ||
        forceKeys?.has(desc.key) ||
        JSON.stringify(drafts[desc.key]) === JSON.stringify(prevServer);
      lastServerValues[desc.key] = val;
      if (wasClean) {
        drafts[desc.key] = val;
      }
    }
  }

  watch([schema, policies], () => syncDrafts(), {
    immediate: true,
  });

  function isDirty(desc: PolicyDescriptor): boolean {
    return JSON.stringify(drafts[desc.key]) !== JSON.stringify(currentValue(desc));
  }

  function boundsError(desc: PolicyDescriptor): string {
    if (!['int', 'duration_seconds', 'bytes', 'int_array'].includes(desc.value_type)) return '';
    const value = drafts[desc.key];
    const values = desc.value_type === 'int_array' ? value : [value];
    if (!Array.isArray(values) || !values.every(Number.isSafeInteger)) return t('policyCenter.errors.invalidInteger');
    const minimum = desc.min ?? (['duration_seconds', 'bytes'].includes(desc.value_type) ? 0 : -Infinity);
    const maximum = desc.max ?? Infinity;
    return values.some(n => n < minimum || n > maximum)
      ? t('policyCenter.errors.outOfBounds', { min: format.value.number(minimum), max: format.value.number(maximum) })
      : '';
  }

  const hasAnyDirtyDraft = computed(() => schema.value?.some(isDirty) ?? false);
  return { drafts, boundsError, isDirty, hasAnyDirtyDraft, syncDrafts, resetDraftState };
}
