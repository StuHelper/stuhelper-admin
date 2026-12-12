export const durationUnits = ['days', 'hours', 'minutes', 'seconds'] as const;

type DurationUnit = (typeof durationUnits)[number];

export type Duration = { amount?: number; unit: DurationUnit };

export const factors: Record<DurationUnit, number> = { days: 86_400, hours: 3600, minutes: 60, seconds: 1 };

export function splitDuration(seconds: number): Duration {
  const unit = durationUnits.find((option) => seconds % factors[option] === 0) ?? 'seconds';
  return { amount: seconds / factors[unit], unit };
}

export function durationSeconds(value: Duration) {
  return typeof value.amount === 'number' && Number.isSafeInteger(value.amount) ? value.amount * factors[value.unit] : 0;
}
