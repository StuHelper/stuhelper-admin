import type { components as Moderation } from '../api/moderation.gen';

import { describe, expect, it } from 'vitest';

import billingContract from '../../../../contracts/billing.openapi.json';
import informationQueryContract from '../../../../contracts/information-query.openapi.json';
import moderationContract from '../../../../contracts/moderation.openapi.json';
import openPlatformContract from '../../../../contracts/open-platform.openapi.json';
import resourcesContract from '../../../../contracts/resources.openapi.json';
import reviewsContract from '../../../../contracts/reviews.openapi.json';
import sessionContract from '../../../../contracts/session.openapi.json';
import { parseCapabilities, parseModules } from '../features/overview/api';
import { parseEntity } from '../features/verification/api';
import { schemaOf } from '../shared/api/schema';
import { routeCapability } from '../shared/capabilities';
import { school, SCHOOL } from './data';
import { handleDemoRequest } from './server';

const parseResource = schemaOf(
  resourcesContract.components.schemas,
  'Resource',
);
const moderationSchemas = moderationContract.components.schemas;
const parseTask = schemaOf<Moderation['schemas']['TaskView']>(moderationSchemas, 'TaskView');
const parseTasks = schemaOf<Moderation['schemas']['TaskView'][]>(moderationSchemas, 'TaskView', true);
const parseSummary = schemaOf<Moderation['schemas']['QueueSummary']>(moderationSchemas, 'QueueSummary');
const parseSaved = schemaOf(moderationSchemas, 'Saved');
const parseAttribution = schemaOf(
  reviewsContract.components.schemas,
  'AttributionPreview',
);

const call = async (path: string, method = 'GET', body?: unknown, headers?: HeadersInit) => {
  const response = await handleDemoRequest(
    new URL(`http://127.0.0.1:5174${path}`),
    method,
    body ? { body: JSON.stringify(body), headers } : undefined,
  );
  return { status: response.status, response };
};

describe('demo server contract alignment', () => {
  it('lists the same named school and default for scoped demo pages', async () => {
    const response = await call('/api/v1/admin/school-options?capability=catalog.maintain');
    expect(response.status).toBe(200);
    const parse = schemaOf(sessionContract.components.schemas, 'AdminSchoolOptions');
    expect(parse(await response.response.json())).toEqual({
      items: [{ id: SCHOOL, name: school.name }],
      default_school_id: SCHOOL,
    });
  });

  it('enables all optional module route capabilities and valid module health records', async () => {
    const cap = await call('/api/v1/system/capabilities');
    expect(cap.status).toBe(200);
    const parsedCap = parseCapabilities(await cap.response.json());
    const enabled = new Set(parsedCap.capabilities);

    for (const path of [
      '/billing/refunds',
      '/qq/groups',
      '/qq-binding',
      '/open-platform',
      '/system/lookup',
    ]) {
      const req = routeCapability(path);
      expect(req && enabled.has(req)).toBe(true);
    }

    const mod = await call('/api/v1/admin/modules');
    expect(mod.status).toBe(200);
    expect(parseModules(await mod.response.json()).length).toBeGreaterThan(0);
  });

  it('returns contract-valid Resource and PDF payloads for /resources/review/', async () => {
    const tasksRes = await call(
      '/api/v1/moderation/tasks?content_kind=resource&state=waiting',
    );
    const tasks = parseTasks(await tasksRes.response.json());
    expect(tasks.length).toBeGreaterThan(0);
    const versionId = tasks[0]!.submission.object_id.replace(/^resource:/, '');

    const detail = await call(`/api/v1/resources/review/${versionId}`);
    expect(detail.status).toBe(200);
    const resource = parseResource(await detail.response.json()) as {
      proposal?: { id: string; state: string };
    };
    expect(resource.proposal?.id).toBe(versionId);
    expect(resource.proposal?.state).toBe('pending');

    const file = await call(`/api/v1/resources/review/${versionId}/file`);
    expect(file.status).toBe(200);
    expect(file.response.headers.get('Content-Type')).toBe('application/pdf');
  });

  it('keeps the published version of a reported resource', async () => {
    const detail = await call('/api/v1/resources/review/x4-v1');
    const resource = await detail.response.json();
    expect(parseResource(resource)).toMatchObject({ current: { id: 'x4-v1', state: 'published' } });
    expect(resource).not.toHaveProperty('proposal');
  });

  it('summarizes categorized and uncategorized demo tasks by school and updates after a decision', async () => {
    const tasksPath = `/api/v1/moderation/tasks?school_id=${SCHOOL}`;
    const summaryPath = `/api/v1/moderation/tasks/summary?school_id=${SCHOOL}`;
    const before = await call(summaryPath);
    expect(before.status).toBe(200);
    expect(parseSummary(await before.response.json())).toEqual({
      school_id: SCHOOL,
      waiting: 6,
      decided: 0,
      failed: 1,
      by_content_kind: { course: 4, mentor: 0, reply: 0, resource: 2 },
      by_request_kind: { review: 2, report: 2, edit_request: 1, delete_request: 0, appeal: 1 },
      by_category: { personal_attack: 1, copyright: 1 },
    });
    const outsideSchool = await call('/api/v1/moderation/tasks/summary?school_id=other-school');
    expect(outsideSchool.status).toBe(403);

    const matches = await call(`${tasksPath}&state=waiting&content_kind=course&category=personal_attack`);
    const matchingTasks = parseTasks(await matches.response.json());
    expect(matchingTasks).toMatchObject([{ id: 'm1', submission: { category: 'personal_attack' } }]);
    const selected = matchingTasks[0]!;
    const otherKind = await call(`${tasksPath}&state=waiting&content_kind=resource&category=personal_attack`);
    expect(parseTasks(await otherKind.response.json())).toEqual([]);

    const result = await call(`/api/v1/moderation/tasks/${selected.id}/decisions`, 'POST', {
      revision: selected.revision,
      decision: {
        object_id: selected.submission.object_id,
        revision: selected.object_revision,
        action: 'hide',
        category: 'harassment_discrimination',
      },
    });
    expect(result.status).toBe(200);
    const decided = parseTask(await result.response.json());
    expect(decided).toMatchObject({ state: 'decided', decision: { category: 'harassment_discrimination', reason: 'hide' } });
    const newCategory = await call(`${tasksPath}&state=decided&category=harassment_discrimination`);
    expect(parseTasks(await newCategory.response.json())).toEqual([decided]);
    const oldCategory = await call(`${tasksPath}&category=personal_attack`);
    expect(parseTasks(await oldCategory.response.json())).toEqual([]);

    const after = await call(summaryPath);
    const summary = parseSummary(await after.response.json());
    expect(summary).toMatchObject({
      waiting: 5,
      decided: 1,
      failed: 1,
      by_content_kind: { course: 3, resource: 2 },
      by_request_kind: { report: 1 },
    });
    expect(summary.by_category).toEqual({ copyright: 1 });
  });

  it('opens a content review from the public object and replays the same task', async () => {
    const path = '/api/v1/moderation/tasks';
    const request = { kind: 'review', object_id: 'Rv0000000013' };
    const headers = { 'Idempotency-Key': 'open-demo-review' };
    const outdated = await call(path, 'POST', { ...request, reason: 'obsolete' }, headers);
    expect(outdated.status).toBe(400);
    const created = await call(path, 'POST', request, headers);
    expect(created.status).toBe(200);
    const task = parseTask(await created.response.json());
    expect(task).toMatchObject({ state: 'waiting', submission: { ...request, evidence: [], reason: 'content_review' } });
    const replay = await call(path, 'POST', request, headers);
    expect(parseTask(await replay.response.json())).toEqual(task);
  });

  it('serves the empty lists at the contract routes', async () => {
    const audit = await call('/api/v1/information-query/audit/query', 'POST', {});
    expect(audit.status).toBe(200);
    expect(schemaOf(informationQueryContract.components.schemas, 'AuditPage')(await audit.response.json())).toEqual({ items: [], next_cursor: '' });
    const plans = await call('/api/v1/billing/admin/membership-plans');
    expect(plans.status).toBe(200);
    expect(schemaOf(billingContract.components.schemas, 'AdminMembershipPlanPage')(await plans.response.json())).toEqual({ items: [], next: '' });
    const apps = await call('/api/v1/open-platform/admin/apps');
    expect(apps.status).toBe(200);
    expect(schemaOf(openPlatformContract.components.schemas, 'Applications')(await apps.response.json())).toEqual({ items: [] });
  });

  it('serves editable verification attempt limits and replays the saved receipt', async () => {
    const path = '/api/v1/admin/verification/attempt-policy';
    const { response } = await call(path);
    const initial = parseEntity('AttemptPolicy', await response.json());
    const input = { revision: initial.revision, limits: { ...initial.limits, ip_attempts_per_hour: 32 } };
    const denied = await call(path, 'PUT', input);
    expect(denied.status).toBe(403);

    const session = await call('/api/v1/auth/session');
    const { csrf_token } = await session.response.json();
    const headers = { 'X-CSRF-Token': csrf_token, Origin: 'http://127.0.0.1:5174' };
    const firstKey = { ...headers, 'Idempotency-Key': 'demo-attempt-a' };
    const first = await call(path, 'PUT', input, firstKey);
    const receipt = parseEntity('AttemptPolicy', await first.response.json());
    expect(receipt).toMatchObject({ revision: initial.revision + 1, limits: input.limits });
    const stale = await call(path, 'PUT', input, { ...headers, 'Idempotency-Key': 'demo-attempt-stale' });
    expect(stale.status).toBe(409);

    const next = { revision: receipt.revision, limits: { ...receipt.limits, ip_attempts_per_hour: 36 } };
    const latest = await call(path, 'PUT', next, { ...headers, 'Idempotency-Key': 'demo-attempt-b' });
    expect(parseEntity('AttemptPolicy', await latest.response.json())).toMatchObject({ revision: receipt.revision + 1, limits: next.limits });
    const replayed = await call(path, 'PUT', input, firstKey);
    expect(await replayed.response.json()).toEqual(receipt);
    const reloaded = await call(path);
    expect(parseEntity('AttemptPolicy', await reloaded.response.json()).limits).toEqual(next.limits);
  });

  it('returns contract-valid policy save and review attribution preview responses', async () => {
    const saved = await call('/api/v1/moderation/policies', 'PUT', {
      school_id: 'beihang',
      kind: 'course',
      mode: 'pending',
      blocked_terms: ['spam'],
      revision: 1,
    });
    expect(parseSaved(await saved.response.json())).toEqual({ ok: true });

    const attribution = await call(
      '/api/v1/reviews/admin/entries/Rv0000000003/attribution',
      'POST',
      { teacher_ids: ['p1', 'p2'] },
    );
    expect(attribution.status).toBe(200);
    expect(parseAttribution(await attribution.response.json())).toMatchObject({
      revision: 1,
      evidence_revision: 'demo-ev-1',
      teacher_ids: ['p1', 'p2'],
      previous_teacher_ids: ['p1'],
    });
  });
});
