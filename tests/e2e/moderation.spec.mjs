import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';
import { queueSummary } from './resource-fixture.mjs';

const catalogue = (info) =>
  JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const entryId = 'EnTrY0000001';

const makeEntry = (id, overrides = {}) => ({
  id,
  root_id: id,
  school_id: 'school',
  input: {
    kind: 'course',
    target_id: 'course-1',
    term_id: 'term-1',
    teacher_ids: ['teacher-1'],
    title: `Review ${id}`,
    body: 'Detailed course review body.',
    ratings: [4, 4, 3, 4, 5],
    signed: false,
  },
  author_handle: 'anon-1',
  anonymous: true,
  state: 'pending',
  revision: 2,
  created_at: '2026-11-15T00:00:00Z',
  published_at: null,
  featured: false,
  ...overrides,
});

const makeTask = (id, objectId) => ({
  id,
  school_id: 'school',
  content_kind: 'review',
  submission: {
    object_id: objectId,
    kind: 'report',
    reason: 'Spam link in body',
    evidence: [],
  },
  object_revision: 2,
  revision: 3,
  state: 'waiting',
  created_at: '2026-11-15T00:00:00Z',
  updated_at: '2026-11-15T01:00:00Z',
});

const schoolObj = {
  id: 'school',
  kind: 'school',
  school_id: 'school',
  name: 'Demo University',
  credits: null,
  aliases: [],
  revision: 1,
  updated_at: '2026-11-01T00:00:00Z',
};

function mockCatalogSchool(page) {
  return page.route('**/api/v1/catalog/objects**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/lookup')) {
      return route.fulfill({ json: { items: [], missing_ids: [] } });
    }
    return route.fulfill({ json: { items: [schoolObj], next: '' } });
  });
}

test('moderation previews and applies multiple teachers from the review term', async ({ page }, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  const task = makeTask('reviewux-task', entryId);
  const entry = makeEntry(entryId, { state: 'published' });
  let previewBody;
  let decisionBody;
  await page.route('**/api/v1/catalog/objects**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/lookup')) {
      return route.fulfill({ json: { items: [], missing_ids: [] } });
    }
    if (url.searchParams.get('kind') !== 'teacher') {
      return route.fulfill({ json: { items: [schoolObj], next: '' } });
    }
    expect(url.searchParams.get('course_id')).toBe('course-1');
    expect(url.searchParams.get('term_id')).toBe('term-1');
    const items = [1, 2].map((id) => ({
      ...schoolObj, id: `teacher-${id}`, address_id: `teacher-address-${id}`, kind: 'teacher', name: `Professor ${id}`,
    }));
    return route.fulfill({ json: { items, next: '' } });
  });
  await page.route('**/api/v1/reviews/admin/entries/**', (route) => {
    const request = route.request();
    const target = new URL(request.url()).pathname.split('/')[6];
    expect(target).toBe(entryId);
    if (request.url().includes('/attribution')) {
      previewBody = request.postDataJSON();
      return route.fulfill({ json: { revision: 2, evidence_revision: 'reviewux-evidence', teacher_ids: previewBody.teacher_ids, previous_teacher_ids: ['teacher-1'] } });
    }
    if (request.url().includes('/history')) return route.fulfill({ json: [] });
    return route.fulfill({ json: entry });
  });
  await page.route('**/api/v1/moderation/tasks**', (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.endsWith('/summary')) return route.fulfill({ json: queueSummary({ waiting: 1 }) });
    if (path.endsWith('/decisions')) {
      decisionBody = req.postDataJSON();
      return route.fulfill({ json: { ...task, state: 'applied', revision: 4, decision: { ...decisionBody.decision, id: 'decision-reassign', reason: decisionBody.decision.action } } });
    }
    if (path.endsWith('/tasks/page')) return route.fulfill({ json: { items: [task], next_cursor: '' } });
    return route.fulfill({ json: path.endsWith('/tasks') ? [task] : task });
  });
  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: all.common.open, exact: true }).click();
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  await expect(drawer.getByText('Professor 1', { exact: true })).toBeVisible();
  const dropdown = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)');
  await drawer.locator('#decisionpanel-field-1').click();
  await dropdown.getByText(all.moderation.actions.reassign, { exact: true }).click();
  await drawer.locator('#decisionpanel-field-2').click();
  await dropdown.getByText('Professor 2', { exact: true }).click();
  await drawer.locator('#decisionpanel-field-2').press('Escape');
  await drawer.getByRole('button', { name: all.moderation.previewAttribution, exact: true }).click();
  const attribution = all.moderation.attributionResult.replace('{teachers}', 'Professor 1, Professor 2');
  await expect(drawer.getByText(attribution, { exact: true })).toBeVisible();
  expect(previewBody).toEqual({ teacher_ids: ['teacher-1', 'teacher-2'] });
  await expect(drawer.locator('#decisionpanel-field-4')).toHaveCount(0);
  await drawer.getByRole('button', { name: all.moderation.applyDecision, exact: true }).click();
  await expect.poll(() => decisionBody).toMatchObject({ decision: {
    action: 'reassign', object_id: entryId, evidence_revision: 'reviewux-evidence', teacher_ids: ['teacher-1', 'teacher-2'],
  } });
  expect(decisionBody.decision).not.toHaveProperty('reason');
  expect(decisionBody.decision).not.toHaveProperty('id');
});

test('queue batch preview applies decisions per item and content view handles unpublished entries', async ({
  page,
}, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const all = catalogue(info);
  const m = all.moderation;
  const writes = [];
  let applied = false;
  await page.route('**/api/v1/moderation/tasks**', (route) => {
    const req = route.request();
    const u = new URL(req.url());
    if (u.pathname.endsWith('/summary')) {
      return route.fulfill({ json: queueSummary({ waiting: applied ? 0 : 1 }) });
    }
    if (u.pathname.endsWith('/batch-preview')) {
      const body = req.postDataJSON();
      writes.push({
        kind: 'preview',
        body,
        key: req.headers()['idempotency-key'],
      });
      return route.fulfill({
        json: {
          preview_token: 'tok-batch-1',
          items: body.items.map((item) => ({
            id: item.id,
            state: 'decided',
            code: '',
          })),
        },
      });
    }
    if (u.pathname.endsWith('/batch')) {
      const body = req.postDataJSON();
      writes.push({
        kind: 'apply',
        body,
        key: req.headers()['idempotency-key'],
      });
      applied = true;
      return route.fulfill({
        json: {
          preview_token: body.preview_token,
          items: body.items.map((item) => ({
            id: item.id,
            state: 'applied',
            code: '',
          })),
        },
      });
    }
    if (req.method() === 'POST' && u.pathname.endsWith('/decisions')) {
      const body = req.postDataJSON();
      writes.push({
        kind: 'decision',
        body,
        key: req.headers()['idempotency-key'],
      });
      return route.fulfill({
        json: {
          ...makeTask('task-direct', entryId),
          state: 'applied',
          revision: 4,
          decision: { ...body.decision, id: 'decision-direct', reason: body.decision.action },
        },
      });
    }
    if (req.method() === 'POST' && u.pathname.endsWith('/tasks')) {
      const body = req.postDataJSON();
      writes.push({ kind: 'open', body, key: req.headers()['idempotency-key'] });
      const task = makeTask('task-direct', entryId);
      return route.fulfill({ json: { ...task, submission: { ...task.submission, kind: 'review', reason: 'content_review' } } });
    }
    if (u.searchParams.get('object_id')) {
      return route.fulfill({ json: [] });
    }
    return route.fulfill({
      json: { items: applied ? [] : [makeTask('t-1', entryId)], next_cursor: '' },
    });
  });
  await page.route('**/api/v1/reviews/admin/entries**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/history')) {
      return route.fulfill({ json: [makeEntry(entryId)] });
    }
    if (u.pathname.endsWith(`/${entryId}`)) {
      return route.fulfill({ json: makeEntry(entryId) });
    }
    return route.fulfill({
      json: { items: [makeEntry(entryId)], next: '' },
    });
  });

  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}`);
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr',
  );
  await page
    .getByRole('row')
    .filter({ hasText: 'Spam link in body' })
    .getByRole('checkbox')
    .check();
  await expect(page.locator('#moderationview-field-6')).toHaveCount(0);
  const previewButton = page.getByRole('button', { name: m.previewBatch, exact: true });
  await expect(previewButton).toBeEnabled();
  await previewButton.click();
  await expect(page.getByText('t-1', { exact: true })).toBeVisible();
  const preview = writes.find((write) => write.kind === 'preview')?.body;
  expect(preview).toEqual({
    items: [{ id: 't-1', revision: 3, decision: { object_id: entryId, revision: 2, action: 'hide' } }],
  });
  await page.getByRole('button', { name: m.applyBatch, exact: true }).click();
  expect(writes.find((write) => write.kind === 'apply')?.body).toEqual({
    ...preview,
    preview_token: 'tok-batch-1',
  });

  // Content view renders unpublished entry (published_at: null) as notProvided, never 1970.
  await page.goto(
    `${base}/moderation/content?lang=${info.project.metadata.locale}`,
  );
  const row = page.getByRole('row').filter({ hasText: `Review ${entryId}` });
  await expect(
    row.getByText(all.common.notProvided, { exact: true }),
  ).toBeVisible();
  await expect(row).not.toContainText('1970');
  await row.getByRole('button', { name: all.common.open, exact: true }).click();
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  await drawer.locator('#decisionpanel-field-1').click();
  await page.locator('.ant-select-dropdown:visible').getByText(m.actions.publish, { exact: true }).click();
  await drawer.getByRole('button', { name: m.applyDecision, exact: true }).click();
  await expect.poll(() => writes.filter((write) => ['decision', 'open'].includes(write.kind))).toEqual([
    { kind: 'open', key: expect.any(String), body: { object_id: entryId, kind: 'review' } },
    { kind: 'decision', key: expect.any(String), body: { revision: 3, decision: { action: 'publish', object_id: entryId, revision: 2 } } },
  ]);
});

test('editing the batch action invalidates a pending preview and confirms only the new snapshot', async ({
  page,
}, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const { moderation: labels } = catalogue(info);
  const secondId = 'EnTrY0000002';
  const tasks = [makeTask('task-first', entryId), makeTask('task-second', secondId)];
  const previews = [];
  const decisions = [];
  let delayEntry = true;
  let releaseEntry;
  const delayedEntry = new Promise(resolve => { releaseEntry = resolve; });
  await page.route('**/api/v1/moderation/tasks**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/summary')) {
      return route.fulfill({ json: queueSummary({ waiting: tasks.length }) });
    }
    if (path.endsWith('/batch-preview') || path.endsWith('/batch')) {
      const body = route.request().postDataJSON();
      const applying = path.endsWith('/batch');
      (applying ? decisions : previews).push(body);
      return route.fulfill({
        json: {
          preview_token: 'confirmed-batch',
          items: body.items.map(({ id }) => ({ id, state: 'decided', code: '' })),
        },
      });
    }
    return route.fulfill({ json: { items: tasks, next_cursor: '' } });
  });
  await page.route('**/api/v1/reviews/admin/entries/*', async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    if (id === secondId && delayEntry) {
      delayEntry = false;
      await delayedEntry;
    }
    return route.fulfill({ json: makeEntry(id) });
  });

  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}`);
  const rows = page.getByRole('row').filter({ hasText: 'Spam link in body' });
  await rows.nth(0).getByRole('checkbox').check();
  await rows.nth(1).getByRole('checkbox').check();
  const preview = page.getByRole('button', { name: labels.previewBatch, exact: true });
  const apply = page.getByRole('button', { name: labels.applyBatch, exact: true });

  const pending = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(`/${secondId}`));
  await preview.click();
  await pending;
  await page.locator('.ant-select-selector').filter({ has: page.locator('#moderationview-field-5') }).click();
  await page.locator('.ant-select-item-option-content').filter({ hasText: labels.actions.dismiss }).click();
  releaseEntry();
  await expect(preview).not.toHaveClass(/ant-btn-loading/);
  await expect(apply).toHaveCount(0);

  await preview.click();
  await expect(apply).toBeVisible();
  await expect(page.getByText(`Review ${entryId}`, { exact: true })).toBeVisible();
  await expect(page.getByText(`Review ${secondId}`, { exact: true })).toBeVisible();
  expect(previews).toHaveLength(1);
  expect(previews[0].items.map(item => item.decision.action)).toEqual(['dismiss', 'dismiss']);
  await apply.click();
  await expect.poll(() => decisions).toEqual([{ ...previews[0], preview_token: 'confirmed-batch' }]);
});

test('moderation policy saves with revision and presentation keeps drafts across rating languages and retries with the original key', async ({
  page,
}, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const all = catalogue(info);
  const m = all.moderation;
  const policyWrites = [];
  const presentationWrites = [];
  let failOnce = true;

  await page.route('**/api/v1/moderation/policies**', (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({
        json: {
          configured: {
            school_id: 'school',
            kind: 'course',
            mode: 'published',
            blocked_terms: ['spam'],
            revision: 4,
          },
          effective: {
            school_id: 'school',
            kind: 'course',
            mode: 'published',
            blocked_terms: ['spam'],
            revision: 4,
          },
          source: 'school',
        },
      });
    }
    const body = req.postDataJSON();
    policyWrites.push({ body, key: req.headers()['idempotency-key'] });
    return route.fulfill({ json: { ok: true } });
  });

  await page.route('**/api/v1/reviews/admin/presentation**', (route) => {
    const req = route.request();
    if (req.method() === 'GET') {
      return route.fulfill({
        json: {
          configured: null,
          effective: {
            school_id: 'school',
            revision: 0,
            rating_texts: {},
          },
          source: 'default',
        },
      });
    }
    const body = req.postDataJSON();
    presentationWrites.push({ body, key: req.headers()['idempotency-key'] });
    if (failOnce) {
      failOnce = false;
      return route.fulfill({
        status: 504,
        json: { code: 'timeout', request_id: 'req-p1' },
      });
    }
    const saved = { ...body, revision: 1 };
    return route.fulfill({
      json: { configured: saved, effective: saved, source: 'school' },
    });
  });

  await page.goto(
    `${base}/moderation/policies?lang=${info.project.metadata.locale}`,
  );
  await page.locator('#policyview-field-2').fill('spam\ncheat');
  await page
    .getByRole('button', { name: all.common.save, exact: true })
    .click();
  await expect(page.getByText(all.common.saved, { exact: true })).toBeVisible();
  expect(policyWrites[0].body).toEqual({
    school_id: 'school',
    kind: 'course',
    mode: 'published',
    blocked_terms: ['spam', 'cheat'],
    revision: 4,
  });

  await page.goto(
    `${base}/moderation/presentation?lang=${info.project.metadata.locale}`,
  );
  const selectLanguage = async (code) => {
    await page
      .locator('.ant-form-item')
      .filter({ hasText: m.ratingLanguage })
      .locator('.ant-select-selector')
      .click();
    await page
      .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
      .getByTitle(code, { exact: true })
      .click();
  };

  await selectLanguage('zh-CN');
  await page.locator('#presentation-zh-CN-0-1').fill('不推荐自定义');
  await selectLanguage('en-US');
  await page.locator('#presentation-en-US-0-1').fill('Custom level 1');
  await selectLanguage('zh-CN');
  await expect(page.locator('#presentation-zh-CN-0-1')).toHaveValue(
    '不推荐自定义',
  );

  await page
    .getByRole('button', { name: all.common.save, exact: true })
    .click();
  const retryButton = page.getByRole('button', {
    name: all.common.retryOriginal,
    exact: true,
  });
  await expect(retryButton).toBeVisible();
  await retryButton.click();
  await expect(page.getByText(all.common.saved, { exact: true })).toBeVisible();
  expect(presentationWrites).toHaveLength(2);
  expect(presentationWrites[0].key).toBeTruthy();
  expect(presentationWrites[1].key).toBe(presentationWrites[0].key);
  expect(presentationWrites[1].body.rating_texts['zh-CN'][0][1]).toBe(
    '不推荐自定义',
  );
  expect(presentationWrites[1].body.rating_texts['en-US'][0][1]).toBe(
    'Custom level 1',
  );
});

test('a moderator rejects the selected follow-up without deciding its sibling or the original review', async ({ page }, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const messages = catalogue(info);
  const entry = makeEntry('PoSt00000001', {
    state: 'published',
    appends: ['first', 'second'].map(id => ({ id, body: `Follow-up ${id}`, state: 'published', review_requested: true, created_at: '2026-11-19T00:00:00Z' })),
  });
  const tasks = entry.appends.map(item => {
    const task = makeTask(`task-${item.id}`, entry.id);
    return { ...task, submission: { ...task.submission, append_id: item.id, kind: 'review', reason: `Review ${item.id}` } };
  });
  const decisions = [];
  await page.route('**/api/v1/moderation/tasks**', route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/summary')) {
      const waiting = tasks.filter((task) => task.state === 'waiting').length;
      return route.fulfill({ json: queueSummary({ waiting, reviews: waiting }) });
    }
    const task = tasks.find(row => path.includes(`/${row.id}`));
    if (task && path.endsWith('/decisions')) {
      const { decision } = request.postDataJSON();
      decisions.push(decision);
      task.state = 'applied';
      return route.fulfill({ json: { ...task, decision: { ...decision, id: 'decision-append', reason: decision.action } } });
    }
    if (path.endsWith('/tasks/page')) return route.fulfill({ json: { items: tasks, next_cursor: '' } });
    return route.fulfill({ json: task ?? tasks });
  });
  await page.route('**/api/v1/reviews/admin/entries/PoSt00000001**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/history')) return route.fulfill({ json: [] });
    expect(url.searchParams.get('include_appends')).toBe('true');
    return route.fulfill({ json: entry });
  });
  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}`);
  await page.getByRole('row').filter({ hasText: 'Review second' }).getByRole('button', { name: messages.common.open }).click();
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  await expect(drawer.getByText('Follow-up second', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Follow-up first', { exact: true })).toHaveCount(0);
  const selector = drawer.locator('.ant-select').filter({ has: page.locator('#decisionpanel-field-1') });
  await selector.locator('.ant-select-selector').click();
  const option = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(messages.moderation.actions.reject_append, { exact: true });
  await expect(option).toBeVisible();
  await selector.getByRole('combobox').press('ArrowDown');
  await selector.getByRole('combobox').press('Enter');
  await expect(selector).toContainText(messages.moderation.actions.reject_append);
  const category = drawer.locator('.ant-select').filter({ has: page.locator('#decisionpanel-field-category') });
  await category.locator('.ant-select-selector').click();
  await category.getByRole('combobox').fill(messages.moderation.categories.other);
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByTitle(messages.moderation.categories.other, { exact: true }).click();
  await expect(drawer.locator('#decisionpanel-field-4')).toHaveCount(0);
  const submit = drawer.locator('button[type="submit"]');
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect.poll(() => decisions.length).toBe(1);
  expect(decisions[0]).toMatchObject({
    object_id: entry.id,
    append_id: 'second',
    action: 'reject_append',
    category: 'other',
  });
  expect(decisions[0]).not.toHaveProperty('reason');
  expect(decisions[0]).not.toHaveProperty('id');
  expect(tasks[0].state).toBe('waiting');
});

test('the queue shows each task category and filters by a chosen category', async ({ page }, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const m = catalogue(info).moderation;
  const queries = [];
  await page.route('**/api/v1/moderation/tasks**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/summary')) {
      return route.fulfill({ json: queueSummary({ waiting: 2, byCategory: { privacy_leak: 1 } }) });
    }
    if (u.pathname !== '/api/v1/moderation/tasks/page') return route.fallback();
    queries.push(u.searchParams.get('category') ?? '');
    const categorised = { ...makeTask('task-1', entryId), submission: { ...makeTask('task-1', entryId).submission, category: 'privacy_leak' } };
    const plain = makeTask('task-2', 'entry-2');
    return route.fulfill({ json: { items: u.searchParams.get('category') ? [categorised] : [categorised, plain], next_cursor: '' } });
  });
  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('cell', { name: m.categories.privacy_leak, exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: m.uncategorized, exact: true })).toBeVisible();
  await page.locator('.ant-select').filter({ has: page.locator('#moderationview-field-category') }).click();
  await page.locator('#moderationview-field-category').fill(m.categories.privacy_leak);
  await page.locator('.ant-select-item-option').filter({ hasText: m.categories.privacy_leak }).first().click();
  await page.locator('form button[type="submit"]').first().click();
  await expect.poll(() => queries.at(-1)).toBe('privacy_leak');
});

test('the resource policy fixes manual review and previews blocked terms before saving', async ({ page }, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const { common, moderation: labels, resources } = catalogue(info);
  const writes = [];
  const samples = [];
  await page.route('**/api/v1/moderation/policies**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname.endsWith('/preview')) {
      samples.push(request.postDataJSON());
      return route.fulfill({ json: { result: 'blocked', source: 'candidate', effective_mode: 'pending', matched_terms: ['sample term'] } });
    }
    const kind = url.searchParams.get('kind') ?? 'resource';
    if (request.method() === 'PUT') writes.push(request.postDataJSON());
    const policy = writes.at(-1) ?? { kind, school_id: 'school', mode: kind === 'resource' ? 'pending' : 'published', blocked_terms: [], revision: 0 };
    return route.fulfill({ json: { configured: policy, effective: policy, source: 'school' } });
  });
  await page.goto(`${base}/moderation/policies?lang=${info.project.metadata.locale}`);
  await page.locator('#policyview-field-1').press('ArrowDown');
  await expect(page.locator('.ant-select-dropdown:visible').getByText(labels.kind.resource, { exact: true })).toBeVisible();
  await page.locator('.ant-select-dropdown:visible').getByText(labels.kind.resource, { exact: true }).click();
  await expect(page.getByText(labels.policyModes.pending, { exact: true })).toBeVisible();
  await expect(page.getByRole('radio')).toHaveCount(0);
  await page.getByLabel(labels.blockedTerms, { exact: true }).fill('sample term');
  await page.getByLabel(resources.title, { exact: true }).fill('A sample term appears here');
  await page.getByRole('button', { name: labels.policyPreview, exact: true }).click();
  await expect(page.getByRole('status')).toContainText(labels.policyPreviewBlocked);
  expect(samples[0]).toMatchObject({ kind: 'resource', mode: 'pending', title: 'A sample term appears here', blocked_terms: ['sample term'] });
  expect(writes).toEqual([]);
  await page.getByRole('button', { name: common.save, exact: true }).click();
  await expect.poll(() => writes[0]).toMatchObject({ kind: 'resource', mode: 'pending', blocked_terms: ['sample term'] });
});

test('overview opens all waiting community kinds and paginates only unfinished kinds', async ({ page }, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const all = catalogue(info);
  const kinds = ['community_post', 'community_comment', 'boya_material'];
  const queries = [];
  await page.route('**/api/v1/admin/overview**', (route) => route.fulfill({ json: {
    generated_at: '2026-12-12T00:00:00Z', degraded_modules: [], pending_community: 4,
    pending_verifications: 3, pending_student_verifications: 1, pending_teacher_verifications: 2,
  } }));
  const summary = queueSummary({ waiting: 4 });
  Object.assign(summary.by_content_kind, { course: 0, community_post: 1, community_comment: 2, boya_material: 1 });
  await page.route('**/api/v1/moderation/tasks/summary**', route => route.fulfill({ json: summary }));
  await page.route('**/api/v1/moderation/tasks/page**', route => {
    const params = new URL(route.request().url()).searchParams;
    const kind = params.get('content_kind');
    const after = params.get('after');
    queries.push({ kind, after, school: params.get('school_id'), state: params.get('state') });
    const id = after || kind;
    const task = { ...makeTask(id, `community:${id}`), content_kind: kind };
    return route.fulfill({ json: {
      items: [task],
      next_cursor: kind === 'community_comment' && !after ? 'comment-2' : '',
    } });
  });
  await page.goto(`${base}/?lang=${info.project.metadata.locale}&school=school`);
  const grid = page.getByTestId('overview-todo-grid');
  await expect(grid.getByText(all.overview.todo.studentVerification, { exact: true })).toBeVisible();
  await expect(grid.getByText(all.overview.todo.teacherVerification, { exact: true })).toBeVisible();
  await expect(grid.getByText(all.overview.todo.verification, { exact: true })).toHaveCount(0);
  expect(queries).toEqual([]);
  await grid.getByText(all.overview.todo.community, { exact: true }).click();
  await expect(page).toHaveURL(/\/moderation\/queue\?state=waiting&type=community&school=school$/);
  await expect(page.locator('.moderation-filters')).toContainText(all.moderation.kind.community);
  const rows = page.locator('tr[data-row-key]');
  await expect(rows).toHaveCount(3);
  for (const kind of kinds) {
    await expect(rows.filter({ hasText: all.moderation.kind[kind] })).toHaveCount(1);
    expect(queries).toContainEqual({ kind, after: null, school: 'school', state: 'waiting' });
  }
  await page.getByRole('button', { name: all.common.loadMore, exact: true }).click();
  await expect(rows).toHaveCount(4);
  await expect(rows.filter({ hasText: all.moderation.kind.community_comment })).toHaveCount(2);
  expect(queries).toHaveLength(4);
  expect(queries[3]).toEqual({ kind: 'community_comment', after: 'comment-2', school: 'school', state: 'waiting' });
  await expect(page.getByRole('button', { name: all.common.loadMore, exact: true })).toHaveCount(0);
});

test('community report opens its own panel and offers only report decisions', async ({ page }, info) => {
  await schoolSession(page);
  await mockCatalogSchool(page);
  const all = catalogue(info);
  const task = { ...makeTask('community-task', 'community:p-100'), content_kind: 'community_post' };
  const summary = queueSummary({ waiting: 1 });
  Object.assign(summary.by_content_kind, { course: 0, community_post: 1, community_comment: 0, boya_material: 0 });
  await page.route('**/api/v1/moderation/tasks**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/summary')) return route.fulfill({ json: summary });
    if (path.endsWith('/page')) return route.fulfill({ json: { items: [task], next_cursor: '' } });
    return route.fulfill({ json: path.endsWith('/tasks') ? [task] : task });
  });
  await page.route('**/api/v1/community/admin/entries/p-100', route => route.fulfill({ json: {
    id: 'p-100', school_id: 'school', kind: 'community_post', revision: 2, state: 'published',
    title: 'Synthetic Campus', body: 'Synthetic reported content', channel: 'campus', zone: 'square',
    anonymous: true, author: { anonymous: true, display_name: 'Anonymous', is_viewer: false },
    created_at: task.created_at, updated_at: task.updated_at,
  } }));
  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}&selected=community-task`);
  const panel = page.getByTestId('community-moderation-panel').filter({ visible: true });
  await expect(panel.getByText('Synthetic reported content')).toBeVisible();
  await panel.locator('#community-moderation-action').click();
  const dropdown = page.locator('.ant-select-dropdown:visible');
  for (const action of ['hide', 'delete', 'dismiss']) {
    await expect(dropdown.getByText(all.moderation.actions[action], { exact: true })).toBeVisible();
  }
  for (const action of ['publish', 'restore', 'reassign']) {
    await expect(dropdown.getByText(all.moderation.actions[action], { exact: true })).toHaveCount(0);
  }
});

test('community keyboard review previews protected images and applies only the action for the submission', async ({ page }, info) => {
  test.skip(info.project.name.startsWith('mobile-'), 'Split-pane keyboard interaction');
  await schoolSession(page);
  await mockCatalogSchool(page);
  const tasks = ['review', 'report', 'appeal'].map((kind, i) => {
    const task = makeTask('community-task-' + i, 'community:p-' + i);
    return { ...task, content_kind: 'community_post', submission: { ...task.submission, kind } };
  });
  const decisions = [];
  await page.route('**/api/v1/moderation/tasks**', route => {
    const path = new URL(route.request().url()).pathname;
    const waiting = tasks.filter(task => task.state === 'waiting');
    if (path.endsWith('/summary')) return route.fulfill({ json: queueSummary({ waiting: waiting.length }) });
    if (path.endsWith('/page')) return route.fulfill({ json: { items: waiting, next_cursor: '' } });
    const current = tasks.find(task => path.includes('/' + task.id));
    if (path.endsWith('/decisions')) {
      decisions.push(route.request().postDataJSON().decision.action);
      current.state = 'applied';
    }
    return route.fulfill({ json: current ?? waiting });
  });
  await page.route('**/api/v1/community/media/ref-test', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
  }));
  await page.route('**/api/v1/community/admin/entries/p-*', route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return route.fulfill({ json: {
      id, school_id: 'school', kind: 'community_post', revision: 2,
      state: { 'p-0': 'pending_review', 'p-1': 'published', 'p-2': 'restricted' }[id],
      title: 'Synthetic post', body: 'Body ' + id, images: ['ref-test'], channel: 'campus', zone: 'square',
      anonymous: true, author: { anonymous: true, display_name: 'Anonymous', is_viewer: false },
      created_at: tasks[0].created_at, updated_at: tasks[0].updated_at,
    } });
  });
  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}&selected=community-task-0`);
  const panel = page.getByTestId('community-moderation-panel');
  await expect(panel).toContainText('Body p-0');
  await page.keyboard.press('Space');
  const modal = page.getByTestId('moderation-preview-modal');
  await expect(modal).toContainText('Body p-0');
  await expect(modal.locator('img')).toHaveAttribute('src', '/api/v1/community/media/ref-test');
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(panel.locator('[data-testid="community-image-loading"]')).toHaveCount(0);
  await expect(panel.locator('img[data-ref-id="ref-test"]')).toBeVisible();
  await page.keyboard.press('a');
  await expect(panel).toContainText('Body p-1');
  await page.keyboard.press('r');
  await expect(panel.locator('#community-moderation-category')).toBeFocused();
  await page.keyboard.type('a');
  expect(decisions).toEqual(['publish']);
  await page.keyboard.press('Escape');
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  await expect(panel.locator('[data-testid="community-image-loading"]')).toHaveCount(0);
  await expect(panel.locator('img[data-ref-id="ref-test"]')).toBeVisible();
  await page.keyboard.press('a');
  await expect(panel).toContainText('Body p-2');
  await expect(panel.locator('[data-testid="community-image-loading"]')).toHaveCount(0);
  await expect(panel.locator('img[data-ref-id="ref-test"]')).toBeVisible();
  await page.keyboard.press('a');
  await expect.poll(() => decisions).toEqual(['publish', 'dismiss', 'restore']);
});
