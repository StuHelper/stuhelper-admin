import { computed } from 'vue';
import { useI18n } from 'vue-i18n';

import { formatBytes } from '@stuhelper/sdk/domains/capacity';
import { createFormatters } from '#/locales/formatting';
import { preferences } from '#/stores/preferences';

export { formatBytes };

/** Locale-aware formatters for the current language and the configured time zone. */
export function useFormat() {
  const { locale } = useI18n();
  return computed(() => ({
    ...createFormatters(locale.value, preferences.app.timezone),
    bytes: (value: number) => formatBytes(locale.value, value),
  }));
}
