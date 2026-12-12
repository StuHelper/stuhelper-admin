import { computed } from 'vue';

import dayjs from 'dayjs';
import timezone from 'dayjs/plugin/timezone';
import utc from 'dayjs/plugin/utc';

import { preferences } from '#/stores/preferences';

dayjs.extend(utc);
dayjs.extend(timezone);

export const wallTimeFormat = 'YYYY-MM-DDTHH:mm:ss';

/** Display a stored instant as a date-picker value in the application's time zone. */
export function instantToWallTime(value: string, zone: string): string | undefined {
  const instant = dayjs.utc(value);
  return instant.isValid() ? instant.tz(zone).format(wallTimeFormat) : undefined;
}

/** Interpret a date-picker value in the application's time zone. */
export function wallTimeToInstant(
  value: null | string | undefined,
  zone: string,
): string | undefined {
  if (!value) return;
  const wall = dayjs.utc(value);
  if (!wall.isValid() || wall.format(wallTimeFormat) !== value) return;

  // Applying both surrounding offsets rejects skipped times and selects the
  // earlier instant when clocks repeat a time on the same calendar day.
  for (const day of [-1, 1]) {
    const offset = wall.add(day, 'day').tz(zone).utcOffset();
    const instant = wall.subtract(offset, 'minute');
    if (instant.tz(zone).format(wallTimeFormat) === value) {
      return instant.toISOString();
    }
  }
}

export function useDateTimeInput() {
  const zone = computed(() => preferences.app.timezone);
  return {
    zone,
    toInstant: (value: null | string | undefined) => wallTimeToInstant(value, zone.value),
    fromInstant: (value: string) => instantToWallTime(value, zone.value),
    invalid: (...values: (null | string | undefined)[]) =>
      values.some((value) => !!value && !wallTimeToInstant(value, zone.value)),
  };
}
