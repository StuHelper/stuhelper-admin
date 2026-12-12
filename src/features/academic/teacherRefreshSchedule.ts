import type { components as Catalog } from '@stuhelper/sdk/generated/catalog';
import type { Http } from '#/shared/api/http';

import { segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { catalogSchemas } from '#/shared/api/schemas/catalog';

export type TeacherRefreshSchedule = Catalog['schemas']['TeacherRefreshSchedule'];
type ScheduleInput = Catalog['schemas']['TeacherRefreshScheduleInput'];

interface ScheduleDraft {
  enabled: boolean;
  days: number[];
  start: string;
  minutes: null | number;
}

const parseSchedule = parseSchema<TeacherRefreshSchedule>(catalogSchemas, 'TeacherRefreshSchedule');

function schedulePath(school: string) {
  return `/api/v1/catalog/admin/schools/${segment(school)}/teacher-sites/refresh-schedule`;
}

export class TeacherRefreshScheduleApi {
  constructor(private readonly http: Http) {}

  read(school: string, signal: AbortSignal) {
    return this.http.json(schedulePath(school), parseSchedule, { signal });
  }

  save(school: string, body: ScheduleInput, key: string) {
    return this.http.json(schedulePath(school), parseSchedule, { method: 'PUT', body, key });
  }
}

export function useTeacherRefreshSchedule() {
  return new TeacherRefreshScheduleApi(useHttp());
}

export function scheduleDraft(schedule: TeacherRefreshSchedule): ScheduleDraft {
  const { days, enabled, start_minute, window_minutes } = schedule.policy;
  const hour = String(Math.floor(start_minute / 60)).padStart(2, '0');
  const minute = String(start_minute % 60).padStart(2, '0');
  return { days: [...days], enabled, start: `${hour}:${minute}`, minutes: window_minutes };
}

export function buildScheduleInput(draft: ScheduleDraft, revision: number): ScheduleInput | undefined {
  const { days, enabled, start, minutes } = draft;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) || minutes === null || !Number.isInteger(minutes) || minutes < 5 || minutes > 120) {
    return undefined;
  }
  if (days.length === 0 || new Set(days).size !== days.length || days.some((day) => !Number.isInteger(day) || day < 1 || day > 28)) {
    return undefined;
  }
  const startMinute = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
  if (startMinute + minutes > 1440) return undefined;
  return { expected_revision: revision, policy: { enabled, days: days.toSorted((a, b) => a - b), start_minute: startMinute, window_minutes: minutes } };
}
