import { describe, expect, it } from 'vitest';

import { normalizeCode } from '#/shared/api/errors';
import { Http } from '#/shared/api/http';
import { moderationSchemas } from '#/shared/api/schemas/moderation';
import { sessionSchemas } from '#/shared/api/schemas/session';
import { parseSchema } from '#/shared/api/validate';

import { AcademicAdminApi } from './api';

describe('community admin moderation & contract remediation', () => {
  it('accepts community content counts in QueueSummary without strictObject failure', () => {
    const parseSummary = parseSchema(moderationSchemas, 'QueueSummary');
    const summary = parseSummary({
      school_id: 'buaa',
      waiting: 5,
      decided: 0,
      failed: 0,
      by_content_kind: {
        course: 1,
        mentor: 0,
        reply: 0,
        resource: 1,
        community_post: 2,
        community_comment: 1,
        boya_material: 1,
      },
      by_request_kind: {
        review: 3,
        report: 1,
        edit_request: 0,
        delete_request: 0,
        appeal: 1,
      },
      by_category: {},
    });
    expect(summary).toBeDefined();
  });

  it('accepts pending_community in AdminOverview and community in Closure.skipped_modules', () => {
    const parseOverview = parseSchema(sessionSchemas, 'AdminOverview');
    expect(
      parseOverview({
        generated_at: '2026-12-12T00:00:00Z',
        pending_reviews: 2,
        pending_community: 3,
        degraded_modules: [],
      }),
    ).toBeDefined();

    const parseClosure = parseSchema(sessionSchemas, 'Closure');
    expect(
      parseClosure({
        id: '0195f2ab-0000-7000-8000-000000000001',
        state: 'closed',
        revision: 1,
        requested_at: '2026-12-12T00:00:00Z',
        cooling_ends_at: '2026-12-19T00:00:00Z',
        completed_steps: ['assets', 'sessions', 'authorizations', 'content'],
        blocker: '',
        points_policy: 'forfeit_all_points_and_pending_deductions',
        profile_id: '0195f2ab-0000-7000-8000-000000000002',
        skipped_modules: ['community'],
      }),
    ).toBeDefined();
  });

  it('normalizes community-prefixed error codes', () => {
    expect(normalizeCode('community_not_found')).toBe('not_found');
    expect(normalizeCode('community_conflict')).toBe('conflict');
    expect(normalizeCode('community_forbidden')).toBe('forbidden');
  });

  it('parses GET /api/v1/community/admin/entries/{id}', async () => {
    const entry = {
      id: 'post-1',
      kind: 'community_post',
      school_id: 'buaa',
      state: 'pending_review',
      revision: 1,
      anonymous: true,
      author: {
        anonymous: true,
        display_name: 'Anonymous',
        is_viewer: false,
      },
      zone: 'square',
      channel: 'campus',
      title: 'Hello',
      body: 'Body text',
      images: ['ref-1'],
      created_at: '2026-12-12T00:00:00Z',
      updated_at: '2026-12-12T00:00:00Z',
    };
    const http = new Http((async (input) => {
      expect(String(input)).toBe('/api/v1/community/admin/entries/post-1');
      return Response.json(entry, {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch);
    const api = new AcademicAdminApi(http);
    await expect(api.adminCommunityEntry('post-1')).resolves.toEqual(entry);
  });
});
