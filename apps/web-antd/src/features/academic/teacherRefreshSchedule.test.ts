import { describe, expect, it } from 'vitest';

import { Http } from '#/shared/api/http';

import { buildScheduleInput, TeacherRefreshScheduleApi } from './teacherRefreshSchedule';

describe('teacher homepage refresh schedule', () => {
  it('sends the current revision and the selected Shanghai time without a reason field', async () => {
    const body = buildScheduleInput({ enabled: true, days: [15, 1], start: '11:35', minutes: 20 }, 2);
    expect(body).toEqual({ expected_revision: 2, policy: { enabled: true, days: [1, 15], start_minute: 695, window_minutes: 20 } });
    if (!body) throw new Error('Missing schedule body');
    const result = { revision: 3, time_zone: 'Asia/Shanghai', updated_at: '2026-12-05T00:00:00Z', policy: body.policy };
    const api = new TeacherRefreshScheduleApi(new Http(async (path, options) => {
      expect(path).toBe('/api/v1/catalog/admin/schools/school%3A1/teacher-sites/refresh-schedule');
      expect(options?.method).toBe('PUT');
      expect(new Headers(options?.headers).get('Idempotency-Key')).toBe('schedule-2');
      expect(JSON.parse(String(options?.body))).toEqual(body);
      return Response.json(result);
    }));
    expect(await api.save('school:1', body, 'schedule-2')).toEqual(result);
  });

  it('blocks partial, out-of-range and cross-midnight windows', () => {
    const draft = { enabled: false, days: [1], start: '23:55', minutes: 5 };
    expect(buildScheduleInput(draft, 0)).toBeDefined();
    expect(buildScheduleInput({ ...draft, minutes: 6 }, 0)).toBeUndefined();
    expect(buildScheduleInput({ ...draft, start: '24:00' }, 0)).toBeUndefined();
    expect(buildScheduleInput({ ...draft, days: [29] }, 0)).toBeUndefined();
    expect(buildScheduleInput({ ...draft, days: [] }, 0)).toBeUndefined();
  });
});
