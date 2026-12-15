import { expect, it } from 'vitest';

import { billingSchemas } from './schemas/billing';
import { catalogSchemas } from './schemas/catalog';
import { communitySchemas } from './schemas/community';
import { groupsSchemas } from './schemas/groups';
import { legalSchemas } from './schemas/legal';
import { mediaSchemas } from './schemas/media';
import { platformSchemas } from './schemas/platform';
import { reviewsSchemas } from './schemas/reviews';
import { sessionSchemas } from './schemas/session';
import { verificationSchemas } from './schemas/verification';
import { parseSchema } from './validate';

it('strips additive fields from read responses and nested objects but validates known fields', () => {
  const parse = parseSchema(communitySchemas, 'AdminEntry');
  const author = { anonymous: false, display_name: 'A', is_viewer: false };
  const entry = {
    id: '1', school_id: 's', kind: 'community_post', state: 'published', revision: 1,
    anonymous: false, author, created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  };
  expect(parse({ ...entry, extra: true, author: { ...author, extra: true } })).toEqual(entry);
  expect(() => parse({ ...entry, revision: 0 })).toThrow();
  expect(() => parse({ ...entry, author: {} })).toThrow();
});

it('ignores new command fields when reading group actions and validates the command kind', () => {
  const parse = parseSchema(groupsSchemas, 'Action');
  const action = {
    id: 'a1', group: 'g1', actor: { issuer: 'test', subject: 'operator' },
    capability: 'warn', command: { kind: 'warn', target: 'member' },
    state: 'succeeded', result: 'ok', created: '2026-12-01T00:00:00Z',
  };
  expect(parse({ ...action, command: { ...action.command, extra: true } })).toEqual(action);
  expect(() => parse({ ...action, command: { kind: 'unknown' } })).toThrow('incompatible');
});

it('discards unknown keys on fixed responses without applying dictionary size limits', () => {
  const extra = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`extra${i}`, true]));
  expect(parseSchema(billingSchemas, 'AdminChannelPage')({ ...extra, items: [], next: '' }))
    .toEqual({ items: [], next: '' });
  expect(parseSchema(legalSchemas, 'AdminDocumentPage')({ ...extra, items: [] })).toEqual({ items: [] });
  expect(parseSchema(mediaSchemas, 'PendingProfileAvatarReviewPage')({ ...extra, items: [] }))
    .toEqual({ items: [] });
  expect(parseSchema(platformSchemas, 'ModuleStatus')({ ...extra, id: 'platform', state: 'ready' }))
    .toEqual({ id: 'platform', state: 'ready' });
  expect(parseSchema(sessionSchemas, 'SessionMutationResult')({ ...extra, success: true }))
    .toEqual({ success: true });
  expect(parseSchema(verificationSchemas, 'EmailTransferWithdrawal')({ ...extra, withdrawn: true }))
    .toEqual({ withdrawn: true });
});

it('preserves verification problem extensions but keeps dynamic field source limits', () => {
  const extensions = Object.fromEntries(Array.from({ length: 1001 }, (_, i) => [`key${i}`, 'source']));
  const problem = { ...extensions, code: 'rate_limited', retry_after_seconds: 5 };
  for (const name of ['Problem', 'RateLimitedProblem']) {
    const parse = parseSchema(verificationSchemas, name);
    expect(parse(problem)).toEqual(problem);
    expect(() => parse({ ...problem, retry_after_seconds: 0 })).toThrow('incompatible');
  }
  const profile = {
    school_id: 's', data_status: 'complete', schema: 'v1', revision: 1,
    collected_at: null, source_revision: '1', fields: {}, field_sources: {},
  };
  const parse = parseSchema(verificationSchemas, 'StudentProfile');
  expect(parse(profile)).toEqual(profile);
  expect(() => parse({ ...profile, field_sources: extensions })).toThrow('incompatible');
});

it('rejects undeclared fields in catalog import input', () => {
  const parse = parseSchema(catalogSchemas, 'Import');
  const input = {
    school_id: 's', source_id: 'a', revision: 1, fetched_at: '2026-12-01T00:00:00Z',
    objects: [], enrollments: [],
  };
  expect(parse(input)).toEqual(input);
  const course = {
    id: 'c', school_id: 's', kind: 'course', name: 'C', credits: null, aliases: [],
    revision: 1, updated_at: input.fetched_at,
  };
  const extended = { ...course, extra: true };
  expect(parseSchema(catalogSchemas, 'Object')(extended)).toEqual(course);
  expect(() => parse({ ...input, objects: [extended] })).toThrow();
  expect(() => parse({ ...input, extra: true })).toThrow();
});

it('strips new fields from nested review input on reads but rejects them on writes', () => {
  const input = {
    kind: 'course', target_id: 'course', title: '', body: '', signed: false,
    ratings: [1, 2, 3, 4, 5], grade: { scale: 'percent', value: 80 },
  };
  const entry = {
    id: '123456789abc', root_id: '123456789abc', school_id: 's', author_handle: 'A',
    anonymous: false, state: 'published', revision: 1, created_at: '2026-12-01T00:00:00Z',
    published_at: null, input,
  };
  const extended = { ...input, grade: { ...input.grade, extra: true } };
  expect(parseSchema(reviewsSchemas, 'AdminEntry')({
    ...entry, input: { ...extended, extra: true },
  })).toEqual(entry);
  const write = parseSchema(reviewsSchemas, 'Input');
  expect(write(input)).toEqual(input);
  expect(() => write(extended)).toThrow();
  expect(() => write({ ...input, extra: true })).toThrow();
});
