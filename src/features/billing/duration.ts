import { useI18n } from 'vue-i18n';
import { useFormat } from '#/shared/format';

// These billing contracts store whole seconds. Use days only when that is lossless.
export const secondsPerDay = 86_400;
const maximumSeconds = 315_576_000; // MembershipPlan, Offer and Rule wire maximum.

export function durationEditor(originalSeconds?: number) {
  const days = (originalSeconds ?? 0) % secondsPerDay === 0;
  const factor = days ? secondsPerDay : 1;
  return {
    days,
    maximum: Math.floor(maximumSeconds / factor),
    before: originalSeconds === undefined ? undefined : originalSeconds / factor,
    amount: (seconds: number) => Number.isFinite(seconds) ? seconds / factor : null,
    seconds: (amount: number | null) => amount === null ? Number.NaN : amount * factor,
    valid: (seconds: number, minimum: 0 | 1) =>
      Number.isSafeInteger(seconds / factor) && seconds >= minimum * factor && seconds <= maximumSeconds,
  };
}

export function useDurationLabel() {
  const { t } = useI18n();
  const format = useFormat();
  return (seconds: number) => {
    if (!seconds) return t('page.billing.config.noExpiry');
    if (seconds % secondsPerDay !== 0) return format.value.number(seconds, { style: 'unit', unit: 'second', unitDisplay: 'long' });
    return t('page.billing.config.days', { days: format.value.number(seconds / secondsPerDay) });
  };
}
