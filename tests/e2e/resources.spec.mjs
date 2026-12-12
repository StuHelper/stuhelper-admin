import fs from 'node:fs';
import path from 'node:path';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = process.env.STUHELPER_CANDIDATES_ORIGIN ?? 'http://127.0.0.1:18786';
test.beforeEach(async ({ page }) => { await schoolSession(page); });
function watch(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text()); });
  return errors;
}
async function fits(page, info) {
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
import { fixture, routes } from './resource-fixture.mjs';

async function open(page, info, path, configure = () => {}) {
  const all = catalogue(info); const errors = watch(page); const s = fixture();
  configure(s);
  await routes(page, s);
  await page.goto(`${base}${path}?lang=${info.project.metadata.locale}`);
  return { all, m: all.resources, c: all.common, s, errors };
}
const lost = (s) => { s.lose = true; };

async function waitForDrawerSettled(page) {
  await expect(page.locator('.ant-drawer-content:visible')).toBeVisible();
  await expect(page.locator('.ant-drawer-content-wrapper[class*="ant-drawer-panel-motion-"]')).toHaveCount(0);
}

async function chooseReviewAction(page, label) {
  await waitForDrawerSettled(page);
  const action = page.locator('#reviewview-field-2');
  await action.scrollIntoViewIfNeeded();
  await action.press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(label, { exact: true }).click();
}

test('category configuration preserves stable ids, fields and original-request retry', async ({ page }, info) => {
  const { m, c, s, errors } = await open(page, info, '/resources/categories');
  await page.getByRole('button', { name: c.edit, exact: true }).click();
  await page.getByRole('group', { name: m.names, exact: true }).first().getByLabel(m.languageNames['zh-CN']).fill('按配置更名');
  lost(s);
  await page.getByRole('button', { name: c.save, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: c.retryOriginal, exact: true }).click();
  const writes = () => s.calls.filter((call) => call.method === 'PUT' && call.path.startsWith('/categories/'));
  await expect.poll(() => writes().length).toBe(2);
  expect(writes()[0].key).toBe(writes()[1].key);
  expect(writes()[0].body).toEqual(writes()[1].body);
  expect(s.category.id).toBe('custom-category');
  expect(s.category.names['zh-CN']).toBe('按配置更名');
  expect(s.category.group_by).toBe('edition');
  expect(s.category.fields[0].kind).toBe('integer');
  await fits(page, info);
  expect(errors).toEqual([]);
});

test('creating categories and folders needs a name but no internal identifier', async ({ page }, info) => {
  const category = await open(page, info, '/resources/categories');
  const { m, c } = category;
  await page.getByRole('button', { name: m.newCategory, exact: true }).click();
  let drawer = page.locator('.ant-drawer-content:visible');
  await expect(drawer).toBeVisible();
  const evidence = process.env.STUHELPER_CATEGORY_SCREENSHOTS;
  if (evidence) await page.screenshot({
    animations: 'disabled',
    path: path.join(evidence, info.project.name + '-' + (process.env.STUHELPER_CATEGORY_PHASE ?? 'category-details') + '.png'),
  });
  await expect(drawer.getByLabel(m.identifier, { exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: c.save, exact: true })).toBeDisabled();
  await drawer.getByLabel(m.languageNames['zh-CN']).fill('课程复习资料');
  await drawer.getByRole('button', { name: c.save, exact: true }).click();
  await expect.poll(() => category.s.category.names['zh-CN']).toBe('课程复习资料');
  expect(category.s.category.id).toMatch(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);

  const folder = await open(page, info, '/resources/directories');
  await page.getByRole('button', { name: m.newFolder, exact: true }).click();
  drawer = page.locator('.ant-drawer-content:visible');
  await expect(drawer.getByLabel(m.identifier, { exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: c.save, exact: true })).toBeDisabled();
  await drawer.getByLabel(m.languageNames['zh-CN']).fill('课程复习资料');
  await drawer.getByRole('button', { name: c.save, exact: true }).click();
  await expect.poll(() => folder.s.directory.names['zh-CN']).toBe('课程复习资料');
  expect(folder.s.directory.id).toMatch(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i);
});

test('grant creation and revocation retain the subject and respect current permissions', async ({ page }, info) => {
  const user = { account: 'issuer:reader', nickname: 'Fixture reader', short_id: 'reader42' };
  await page.clock.setFixedTime(new Date('2029-01-01T12:00:00Z'));
  await page.route('**/api/v1/information-query/users/search', (route) => {
    expect(route.request().postDataJSON()).toEqual({ query: user.short_id, mode: 'selector' });
    return route.fulfill({ json: { items: [user], has_more: false } });
  });
  const { all, m, c, s, errors } = await open(page, info, '/resources', (state) => {
    state.grants.push({ id: 'expired-example', revision: 1, subject_key: 'issuer:past', subject_label: 'Past reader', revoked: false, expires_at: '2029-01-01T11:59:59Z' });
  });
  await page.getByRole('button', { name: c.manage, exact: true }).click();
  const expired = page.getByRole('listitem').filter({ hasText: 'Past reader' });
  await expect(expired.getByText(m.grantExpired, { exact: true })).toBeVisible();
  await expect(expired.getByText(m.active, { exact: true })).toHaveCount(0);
  const grant = page.getByRole('button', { name: m.grant, exact: true });
  await expect(grant).toBeDisabled();
  const query = page.getByRole('searchbox', { name: all.userSearch.query });
  await query.fill(user.short_id);
  await query.press('Enter');
  await page.getByRole('button', { name: all.userSearch.select, exact: true }).click();
  await grant.click();
  const reader = page.getByRole('listitem').filter({ hasText: user.nickname });
  await expect(reader.getByText(m.active, { exact: true })).toBeVisible();
  await expect(page.getByText(user.account, { exact: true })).toHaveCount(0);
  await reader.getByRole('button', { name: m.revoke, exact: true }).click();
  const confirm = page.locator('.ant-popconfirm:visible').filter({ hasText: m.revokeConfirm });
  await expect(confirm).toBeVisible();
  const revocation = page.waitForResponse(response => {
    const request = response.request();
    return request.method() === 'PUT' && new URL(request.url()).pathname.includes('/grants/');
  });
  await confirm.locator('.ant-btn-primary').click();
  const response = await revocation;
  expect(response.ok()).toBe(true);
  const grants = s.calls.filter((call) => call.path.includes('/grants/'));
  expect(grants).toHaveLength(2);
  expect(grants[0].body).toEqual({ subject_key: user.account, revoked: false, revision: 0 });
  expect(grants[1].path).toBe(grants[0].path);
  expect(grants[1].body).toEqual({ subject_key: user.account, revoked: true, revision: 1 });
  await expect(reader.getByText(m.revoked, { exact: true })).toBeVisible();
  await expect(expired.getByText(m.grantExpired, { exact: true })).toBeVisible();
  await page.locator('.ant-drawer-close').click();
  s.reject = true;
  await page.getByRole('button', { name: c.search, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(all.errors.forbidden);
  await expect(page.getByText(user.nickname, { exact: true })).toHaveCount(0);
  await fits(page, info);
  expect(errors).toEqual([]);
});

test('review reads the pending file and retries an unknown decision without duplication', async ({ page }, info) => {
  const { all, m, c, s, errors } = await open(page, info, '/resources/reviews');
  await page.getByRole('button', { name: c.open, exact: true }).click();
  await expect(page.getByText('Fixture notes', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: m.downloadFile, exact: true }).click();
  await expect.poll(() => s.calls.filter((call) => call.path === '/review/version/file').length).toBe(1);
  await expect(page.getByLabel(c.reason, { exact: true })).toHaveCount(0);
  lost(s);
  await page.getByRole('button', { name: all.moderation.applyDecision, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: c.retryOriginal, exact: true }).click();
  const decisions = () => s.calls.filter((call) => call.path.endsWith('/decisions'));
  await expect.poll(() => decisions().length).toBe(2);
  expect(decisions()[0].key).toBe(decisions()[1].key);
  expect(decisions()[0].body).toEqual(decisions()[1].body);
  expect(decisions()[0].body).toEqual({ revision: 1, decision: { object_id: 'resource:version', revision: 2, action: 'publish' } });
  await expect(page.locator('.ant-drawer .ant-alert-success')).toBeVisible();
  await fits(page, info);
  expect(errors).toEqual([]);
});

test('resource delivery recovery applies the result of retrying the original request', async ({ page }, info) => {
  const { all, m, c, s } = await open(page, info, '/resources/reviews');
  const retries = [];
  let recovered = false;
  const failed = { ...s.task, state: 'failed', error_code: 'unavailable' };
  await page.route('**/api/v1/moderation/tasks/**', async (route) => {
    const request = route.request();
    if (new URL(request.url()).pathname.endsWith('/tasks/page')) return route.fallback();
    if (request.method() === 'POST') {
      retries.push({ key: request.headers()['idempotency-key'], body: request.postDataJSON() });
      if (retries.length === 1) return route.abort();
      recovered = true;
    }
    return route.fulfill({ json: recovered ? { ...failed, state: 'applied', revision: 2 } : failed });
  });
  await page.getByRole('button', { name: c.open, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByText('Fixture notes', { exact: true })).toBeVisible();
  await drawer.getByRole('button', { name: all.moderation.retryDelivery, exact: true }).click();
  await drawer.getByRole('button', { name: c.retryOriginal, exact: true }).click();
  await expect(drawer.getByText(all.moderation.taskState.applied, { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: all.moderation.retryDelivery, exact: true })).toHaveCount(0);
  expect(retries).toHaveLength(2);
  expect(retries[1]).toEqual(retries[0]);
});

test('resource review pagination uses the submitted state until the next search', async ({ page }, info) => {
  const { all, c, s } = await open(page, info, '/resources/reviews');
  const seen = [];
  const oldRows = Array.from({ length: 25 }, (_, i) => ({ ...s.task, id: `waiting-${i}`, submission: { ...s.task.submission, reason: `Waiting ${i}` } }));
  const last = { ...s.task, id: 'old-last', submission: { ...s.task.submission, reason: 'Old last row' } };
  const failed = { ...s.task, id: 'new-first', state: 'failed', submission: { ...s.task.submission, reason: 'New first row' } };
  await page.route('**/api/v1/moderation/tasks/page?*', async (route) => {
    const query = Object.fromEntries(new URL(route.request().url()).searchParams);
    seen.push(query);
    if (query.state === 'failed') return route.fulfill({ json: { items: [failed], next_cursor: '' } });
    if (query.after) return route.fulfill({ json: { items: [last], next_cursor: '' } });
    return route.fulfill({ json: { items: oldRows, next_cursor: 'waiting-cursor' } });
  });
  await page.getByRole('button', { name: c.search, exact: true }).click();
  await expect(page.getByText('Waiting 24', { exact: true })).toBeVisible();
  await page.locator('#reviewview-field-1').press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(all.moderation.taskState.failed, { exact: true }).click();
  await page.getByRole('button', { name: c.loadMore, exact: true }).click();
  await expect(page.getByText('Old last row', { exact: true })).toBeVisible();
  expect(seen.at(-1)).toMatchObject({ state: 'waiting', after: 'waiting-cursor' });
  await page.getByRole('button', { name: c.search, exact: true }).click();
  await expect(page.getByText('New first row', { exact: true })).toBeVisible();
  await expect(page.getByText('Old last row', { exact: true })).toHaveCount(0);
  expect(seen.at(-1).after ?? '').toBe('');
});

test('resource review removes the opened material and draft after an explicit download denial', async ({ page }, info) => {
  const { all, m, c, s } = await open(page, info, '/resources/reviews');
  await page.getByRole('button', { name: c.open, exact: true }).click();
  await expect(page.getByText('Fixture notes', { exact: true })).toBeVisible();
  await chooseReviewAction(page, m.reviewActions.reject);
  const apply = page.getByRole('button', { name: all.moderation.applyDecision, exact: true });
  await expect(apply).toBeEnabled();
  s.reject = true;
  await page.getByRole('button', { name: m.downloadFile, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(all.errors.forbidden);
  await expect(page.getByText('Fixture notes', { exact: true })).toHaveCount(0);
  await expect(apply).toHaveCount(0);
  expect(s.calls.filter((call) => call.path.endsWith('/decisions'))).toEqual([]);
  s.reject = false;
  await page.getByRole('button', { name: c.open, exact: true }).click();
  await expect(page.locator('.ant-drawer-content .ant-select-selection-item').getByText(m.reviewActions.publish, { exact: true })).toBeVisible();
});

test('a superseded resource review shows the recorded outcome and hides file actions', async ({ page }, info) => {
  const { all, m, c, s } = await open(page, info, '/resources/reviews');
  s.task = {
    ...s.task, state: 'applied', decision: {
      id: 'historical-decision', object_id: s.task.submission.object_id,
      revision: 2, action: 'publish', signed: false, reason: 'Reviewed and published',
    },
  };
  await page.route('**/api/v1/resources/review/version', route => route.fulfill({
    status: 409, json: { code: 'resource_version_superseded' },
  }));
  await page.getByRole('button', { name: c.open, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByText(m.reviewVersionSuperseded, { exact: true })).toBeVisible();
  await expect(drawer.getByText(all.moderation.taskState.applied, { exact: true })).toBeVisible();
  await expect(drawer.getByText(/Reviewed and published/u)).toBeVisible();
  await expect(drawer.getByRole('button', { name: m.previewFile, exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: m.downloadFile, exact: true })).toHaveCount(0);
  expect(s.calls.some(item => item.path.endsWith('/file'))).toBe(false);
});

test('review downloads the selected attachment and can reject the submitted version', async ({ page }, info) => {
  const { all, m, c, s, errors } = await open(page, info, '/resources/reviews', state => {
    state.version.files = [state.file, { ...state.file, version_id: 'second-file', filename: 'answers.txt' }];
  });
  await page.getByRole('button', { name: c.open, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByText(/original-notes\.txt/)).toBeVisible();
  const attachment = drawer.getByRole('row').filter({ hasText: 'answers.txt' });
  await attachment.getByRole('button', { name: m.downloadFile, exact: true }).click();
  await expect.poll(() => s.calls.find((call) => call.path === '/review/version/file')?.query).toEqual({ file_version_id: 'second-file' });
  await waitForDrawerSettled(page);
  await drawer.locator('#reviewview-field-2').press('ArrowDown');
  const actions = page.locator('.ant-select-dropdown:visible');
  await expect(actions.getByText(m.reviewActions.hide, { exact: true })).toHaveCount(0);
  await actions.getByText(m.reviewActions.reject, { exact: true }).click();
  await expect(drawer.getByLabel(c.reason, { exact: true })).toHaveCount(0);
  await drawer.getByRole('button', { name: all.moderation.applyDecision, exact: true }).click();
  await expect.poll(() => s.calls.find((call) => call.path.endsWith('/decisions'))?.body).toEqual({ revision: 1, decision: { object_id: 'resource:version', revision: 2, action: 'reject' } });
  await fits(page, info);
  expect(errors).toEqual([]);
});

test('an older resource review opens its withdrawn receipt after replacement', async ({ page }, info) => {
  const all = catalogue(info);
  const s = fixture();
  s.task = { ...s.task, state: 'cancelled' };
  await routes(page, s);
  await page.route('**/api/v1/moderation/tasks/page**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    return route.fulfill({ json: { items: query.get('state') === 'cancelled' ? [s.task] : [], next_cursor: '' } });
  });
  await page.route('**/api/v1/resources/review/version', (route) => route.fulfill({
    status: 409,
    json: { code: 'resource_version_superseded' },
  }));
  await page.goto(`${base}/resources/reviews?lang=${info.project.metadata.locale}`);
  await page.locator('#reviewview-field-1').press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(all.moderation.taskState.cancelled, { exact: true }).click();
  await page.getByRole('button', { name: all.common.search, exact: true }).click();
  await page.getByRole('button', { name: all.common.open, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByText(all.resources.reviewVersionSuperseded, { exact: true })).toBeVisible();
  await expect(drawer.getByText(all.moderation.taskState.cancelled, { exact: true })).toBeVisible();
  await expect(drawer.getByRole('button', { name: all.moderation.applyDecision, exact: true })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: all.resources.downloadFile, exact: true })).toHaveCount(0);
});

test('resource state changes use the selected state and current revision', async ({ page }, info) => {
  const { m, c, s, errors } = await open(page, info, '/resources');
  const activate = (locator) => info.project.use.hasTouch ? locator.tap() : locator.click();
  let startWrite;
  let releaseWrite;
  const firstWrite = new Promise((resolve) => { startWrite = resolve; });
  const heldWrite = new Promise((resolve) => { releaseWrite = resolve; });
  await page.route('**/api/v1/resources/items/*/state', async (route) => {
    if (route.request().postDataJSON().revision === 2) {
      startWrite();
      await heldWrite;
    }
    await route.fallback();
  });
  await activate(page.getByRole('button', { name: c.manage, exact: true }));
  const drawer = page.locator('.ant-drawer-content');
  const state = drawer.getByRole('combobox', { name: m.targetState, exact: true });
  const trigger = drawer.locator('.ant-form-item').filter({ hasText: m.targetState }).locator('.ant-select-selector');
  const submit = drawer.getByRole('button', { name: m.applyState, exact: true });
  const options = page.locator('.ant-select-dropdown:visible');
  const changes = () => s.calls.filter((call) => call.path.endsWith('/state')).map((call) => call.body);
  await expect(drawer.getByLabel(c.reason, { exact: true })).toHaveCount(0);
  await expect(submit).toBeDisabled();
  expect(changes()).toEqual([]);
  try {
    await activate(trigger);
    await activate(options.getByText(m.state.blocked, { exact: true }));
    await activate(submit);
    await firstWrite;
    await expect(state).toBeDisabled();
  } finally {
    releaseWrite();
  }
  await expect.poll(changes).toEqual([{ state: 'blocked', revision: 2 }]);
  await expect(drawer.getByRole('status')).toContainText(c.saved);
  await expect(state).toBeEnabled();
  await activate(trigger);
  await activate(options.getByText(m.state.unlisted, { exact: true }));
  await activate(submit);
  await expect.poll(changes).toEqual([{ state: 'blocked', revision: 2 }, { state: 'unlisted', revision: 3 }]);
  await expect(submit).toBeDisabled();
  expect(errors).toEqual([]);
});

test('directory editing saves revision and configured names', async ({ page }, info) => {
  const { m, c, s, errors } = await open(page, info, '/resources/directories');
  await page.getByRole('button', { name: c.edit, exact: true }).click();
  await page.getByRole('group', { name: m.names, exact: true }).getByLabel(m.languageNames['zh-CN']).fill('更名后的目录');
  await page.getByRole('button', { name: c.save, exact: true }).click();
  await expect.poll(() => s.directory.names['zh-CN']).toBe('更名后的目录');
  expect(s.directory.id).toBe('folder');
  expect(s.directory.revision).toBe(2);
  await fits(page, info);
  expect(errors).toEqual([]);
});

test('review keeps its input through reload protection and shows the object in the result', async ({ page }, info) => {
  const { all, m, c, s } = await open(page, info, '/resources/reviews');
  await page.getByRole('button', { name: c.open, exact: true }).click();
  await chooseReviewAction(page, m.reviewActions.reject);
  expect(await page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(true);
  await page.getByRole('button', { name: all.moderation.applyDecision, exact: true }).click();
  await expect.poll(() => s.calls.filter((call) => call.path.endsWith('/decisions')).map((call) => call.body.decision.action)).toEqual(['reject']);
  await expect(page.locator('.ant-alert-success').first()).toContainText('Fixture notes');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

test('staff can open the review queue when the public catalog denies access', async ({ page }, info) => {
  const all = catalogue(info);
  const s = fixture();
  await routes(page, s);
  await page.route('**/api/v1/catalog/objects**', (route) => route.fulfill({ status: 403, json: { code: 'forbidden' } }));
  await page.goto(`${base}/resources/reviews?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('button', { name: all.common.open, exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: all.common.reloadCampus, exact: true })).toHaveCount(0);
  await expect(page.getByLabel(all.common.school)).toHaveCount(0);
});
