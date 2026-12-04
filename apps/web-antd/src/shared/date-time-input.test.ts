import { describe, expect, it } from 'vitest';

import { instantToWallTime, wallTimeToInstant } from './date-time-input';

describe('application time zone inputs', () => {
  it('converts the same wall time to different instants in Shanghai and London across calendar days', () => {
    const selected = '2026-12-02T02:31:09';
    expect(wallTimeToInstant(selected, 'Asia/Shanghai')).toBe('2026-12-01T18:31:09.000Z');
    expect(wallTimeToInstant(selected, 'Europe/London')).toBe('2026-12-02T02:31:09.000Z');
  });

  it('rejects nonexistent local times and chooses the earlier instant when a time is repeated', () => {
    expect(wallTimeToInstant('2026-03-29T01:30:00', 'Europe/London')).toBeUndefined();
    expect(wallTimeToInstant('2026-10-25T01:30:00', 'Europe/London')).toBe('2026-10-25T00:30:00.000Z');
    expect(wallTimeToInstant('2026-02-31T09:30:00', 'Asia/Shanghai')).toBeUndefined();
  });

  it('presents stored instants in the application time zone', () => {
    const stored = '2026-12-01T18:31:09.000Z';
    expect(instantToWallTime(stored, 'Asia/Shanghai')).toBe('2026-12-02T02:31:09');
    expect(instantToWallTime(stored, 'Europe/London')).toBe('2026-12-01T18:31:09');
    expect(instantToWallTime('invalid', 'Asia/Shanghai')).toBeUndefined();
  });
});
