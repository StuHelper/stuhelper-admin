import { describe, expect, it } from 'vitest';

import { Http } from '#/shared/api/http';

import {
  buildDirectoryPolicy,
  directoryPolicyDraft,
  DirectoryProjectionApi,
} from './directoryProjectionApi';

describe('directory publication rules', () => {
  it('publishes structured visibility rules without a reason or generated form fields', async () => {
    const draft = directoryPolicyDraft();
    draft.excluded_course_names = [' Training ', 'Training'];
    draft.category_aliases = [{ from: ' Legacy ', to: ' Current ', retire_source: false }];
    const policy = buildDirectoryPolicy(draft);
    expect(policy).toEqual({
      cutoff_year: 2023,
      cutoff_season: 'autumn',
      excluded_course_names: ['Training'],
      category_aliases: [{ from: 'Legacy', to: 'Current' }],
    });
    const api = new DirectoryProjectionApi(new Http(async (path, options) => {
      expect(path).toBe('/api/v1/catalog/admin/schools/school%3A1/directory-projection');
      expect(new Headers(options?.headers).get('Idempotency-Key')).toBe('queue-1');
      expect(JSON.parse(String(options?.body))).toEqual({ policy });
      return Response.json({
        id: 'projection-one', school_id: 'school:1', status: 'queued', version: null,
        requested_at: '2026-12-05T00:00:00Z', deadline_at: '2026-12-05T00:15:00Z',
        started_at: null, finished_at: null, duration_ms: 0, failure_reason: '',
      }, { status: 202 });
    }));
    expect(await api.publish('school:1', { policy }, 'queue-1')).toMatchObject({ status: 'queued' });
  });

  it('preserves project keys and rejects incomplete rules or an out-of-range cutoff', () => {
    const draft = directoryPolicyDraft({
      cutoff_year: 2024, cutoff_season: 'spring',
      sports: { category_name: 'Sports', projects: [{ name: 'Track', key: 'track-stable', source_codes: ['track-01'] }] },
    });
    const project = draft.sports?.projects[0];
    if (!project) throw new Error('Missing copy of the project');
    project.name = 'Running';
    expect(buildDirectoryPolicy(draft)?.sports?.projects[0]).toEqual({
      name: 'Running', key: 'track-stable', source_codes: ['track-01'],
    });
    project.source_codes = [];
    expect(buildDirectoryPolicy(draft)).toBeUndefined();
    draft.sports = undefined;
    for (const year of [2201, 2024.5, Number.NaN]) {
      draft.cutoff_year = year;
      expect(buildDirectoryPolicy(draft)).toBeUndefined();
    }
    draft.cutoff_year = 2023;
    expect(buildDirectoryPolicy(draft)).toBeUndefined();
  });
});
