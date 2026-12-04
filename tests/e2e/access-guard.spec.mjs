import { randomUUID } from 'node:crypto';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const endpoint = '/api/v1/guard/admin/policy';
const stamp = '2026-12-01T12:00:00Z';
const start = '2026-11-24T12:00:00Z';
const category = 'catalog.list';
const reason = 'Fixture: enrollment starts tomorrow';
const schemas = JSON.parse(fs.readFileSync('contracts/guard.openapi.json', 'utf8')).components.schemas;
const categories = schemas.ReadingCategory.enum;
const kinds = schemas.RuleKind.enum;
const thresholdFor = (window_seconds) => ({ window_seconds, source: 'automatic', auto_min: 1, auto_max: 200 });
const config = {
  rules: categories.flatMap((category) => kinds.map((rule) => ({
    rule, category, mode: 'shadow', thresholds: rule === 'quota' ? [60, 3600, 86_400].map((window) => thresholdFor(window)) : [],
  }))),
  actions: categories.flatMap((category) => Array.from({ length: 5 }, (_, level) => ({ level, category, action: 'allow' }))),
  tides: categories.map((category) => ({ category, mode: 'normal', multiplier: 1 })),
  signals: kinds.map((rule) => ({ rule, weight: 10, decay_seconds: 60 })),
};
const captchaConfig = {
  enabled: false,
  emergency_quota_only: false,
  scenes: Array.from({ length: 3 }, (_, index) => ({ level: index + 1, scene_id: '' })),
  categories: categories.map((category) => ({ category, enabled: false })),
};
const rules = { active: { revision: 3, published_at: stamp, reason: 'Fixture: initial policy', configuration: config } };
const captcha = { active: { revision: 1, published_at: stamp, reason: 'Fixture: initial policy', configuration: captchaConfig } };
const key = { category, rule: 'quota', window_seconds: 60 };
const impact = { key, shadow_hits: 9, affected_accounts: 4, affected_requests: 7 };
const threshold = {
  key, tide: false, method: 'historical_quantile', sample_start_at: start, sample_end_at: stamp, calculated_at: stamp,
  sample_count: 88, quantile_value: 30, value: 55, status: 'calculated',
};
const forbidden = { status: 403, json: { code: 'forbidden' } };

const messages = (info) => JSON.parse(fs.readFileSync(
  `apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8',
));
const target = (info) => `${base}/system/access-guard?lang=${info.project.metadata.locale}`;

function mockPolicy(page, handler) {
  return page.route(`**${endpoint}**`, (route) => {
    const request = route.request();
    const url = new URL(request.url());
    return handler(route, request, url.pathname.slice(endpoint.length), url.searchParams);
  });
}

test.beforeEach(async ({ page }) => {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill(forbidden));
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({
    json: { api_version: 1, capabilities: ['guard.view', 'guard.rules.manage', 'guard.captcha.manage'] },
  }));
});

test('a rules manager saves a draft, previews seven days, publishes and rolls back by revision', async ({ page }, info) => {
  const { accessGuard: text, common } = messages(info);
  let lane = rules;
  const writes = [];
  const csrf = randomUUID();
  await page.context().addCookies([{ url: base, name: 'stuhelper_csrf', value: csrf }]);
  await mockPolicy(page, (route, request, path) => {
    if (request.method() === 'GET') {
      if (path === '/rules') return route.fulfill({ json: lane });
      return route.fulfill(forbidden);
    }
    const body = request.postDataJSON();
    const headers = request.headers();
    writes.push({ path, body, key: headers['idempotency-key'], csrfMatched: headers['x-csrf-token'] === csrf });
    if (path === '/rules/draft') {
      if (writes.length === 1) return route.abort();
      lane = { ...lane, draft: { revision: 8, base_revision: 3, updated_at: stamp, configuration: body.configuration } };
      return route.fulfill({ json: lane });
    }
    if (path === '/rules/preview') {
      return route.fulfill({ json: {
        id: 'fixture-preview', draft_revision: 8, base_revision: 3,
        sample_start: start, sample_end: stamp,
        levels: Array.from({ length: 5 }, (_, level) => ({ level, accounts: level === 2 ? 11 : 0 })),
        rules: [impact],
      } });
    }
    if (path === '/rules/publish') {
      lane = { active: { revision: 4, published_at: stamp, reason: body.reason, configuration: lane.draft.configuration } };
      return route.fulfill({ json: lane });
    }
    if (path === '/rules/rollback') {
      lane = { active: { ...rules.active, revision: 5, reason: body.reason } };
      return route.fulfill({ json: lane });
    }
    return route.fulfill({ status: 500, json: { code: 'unexpected_fixture_request' } });
  });

  await Promise.all([
    page.waitForRequest((request) => new URL(request.url()).pathname === `${endpoint}/rules` && request.method() === 'GET', { timeout: 5000 }),
    page.goto(target(info)),
  ]);
  await expect(page.getByRole('heading', { name: text.title, exact: true })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const quota = page.getByLabel(text.rules.state.replace('{rule}', text.rule.quota), { exact: true });
  const save = page.getByRole('button', { name: text.workflow.saveDraft, exact: true });
  const preview = page.getByRole('button', { name: text.workflow.preview, exact: true });
  const publish = page.getByRole('button', { name: text.workflow.publish, exact: true });
  await expect(quota).toHaveValue('shadow');
  await expect(publish).toHaveCount(0);
  await quota.selectOption('off');
  await save.click();
  await expect(page.getByRole('alert').filter({ hasText: common.uncertain })).toBeVisible();
  await expect(quota).toBeDisabled();
  await page.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(preview).toBeEnabled();
  expect(writes).toHaveLength(2);
  expect(writes[0].key).toBeTruthy();
  expect(writes[0].csrfMatched).toBe(true);
  expect(writes[1]).toEqual(writes[0]);
  expect(writes[0].body).toMatchObject({ expected_revision: 3, expected_draft_revision: 0 });
  expect(writes[0].body.configuration).toEqual({ ...config, rules: config.rules.map((row) => row.rule === 'quota' && row.category === category ? { ...row, mode: 'off' } : row) });
  await preview.click();
  await expect(page.getByRole('heading', { name: text.workflow.previewHeading, exact: true })).toBeVisible();
  await expect(page.getByTestId('guard-level-L2')).toContainText(new Intl.NumberFormat(info.project.metadata.locale).format(11));
  await expect(publish).toBeDisabled();
  await page.getByLabel(text.workflow.publishReason, { exact: true }).fill(reason);
  await publish.click();
  await expect(publish).toHaveCount(0);
  expect(writes[2]).toMatchObject({ path: '/rules/preview', body: { draft_revision: 8 } });
  expect(writes[3]).toMatchObject({ path: '/rules/publish', body: { draft_revision: 8, preview_id: 'fixture-preview', reason } });
  await page.getByRole('button', { name: text.workflow.rollbackHeading, exact: true }).click();
  await page.getByLabel(text.workflow.rollbackTarget, { exact: true }).fill('3');
  await page.getByLabel(text.workflow.rollbackReason, { exact: true }).fill('Fixture: revert enrollment change');
  await page.getByRole('button', { name: text.workflow.rollback, exact: true }).click();
  await expect(quota).toHaveValue('shadow');
  expect(writes[4]).toMatchObject({ path: '/rules/rollback', body: { expected_revision: 4, target_revision: 3, reason: 'Fixture: revert enrollment change' } });
  await expect(page.getByRole('button', { name: text.lane.captcha, exact: true })).toHaveCount(0);
});

test('a CAPTCHA manager edits only the CAPTCHA lane without viewer or rules permissions', async ({ page }, info) => {
  const { accessGuard: text } = messages(info);
  const writes = [];
  await mockPolicy(page, (route, request, path) => {
    if (path === '/captcha' && request.method() === 'GET') return route.fulfill({ json: captcha });
    if (path === '/captcha/draft' && request.method() === 'PUT') {
      const body = request.postDataJSON();
      writes.push(body);
      return route.fulfill({ json: { ...captcha, draft: { revision: 6, base_revision: 1, updated_at: stamp, configuration: body.configuration } } });
    }
    return route.fulfill(forbidden);
  });
  await page.goto(target(info));
  const emergency = page.getByLabel(text.captcha.emergency, { exact: true });
  await emergency.check();
  await page.getByRole('button', { name: text.workflow.saveDraft, exact: true }).click();
  await expect(page.getByRole('button', { name: text.workflow.preview, exact: true })).toBeEnabled();
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ expected_revision: 1, configuration: { enabled: false, emergency_quota_only: true } });
  await expect(page.getByRole('button', { name: text.lane.rules, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: text.lane.overview, exact: true })).toHaveCount(0);
});

test('a viewer sees shadow metrics and audit without managing either lane', async ({ page }, info) => {
  const { accessGuard: text } = messages(info);
  await mockPolicy(page, (route, request, path, query) => {
    if (path === '') return route.fulfill({ json: {
      active: { rules: rules.active, captcha: captcha.active }, drafts: {}, auto_thresholds: [threshold], shadow: [impact],
      runtime: { rules_shadow_only: true, captcha_enabled: false }, access: { rules_manage: false, captcha_manage: false },
      captcha_usage: { calls: 0 },
    } });
    if (path === '/history') {
      expect(query.get('lane')).toBe('rules');
      return route.fulfill({ json: { items: [{ lane: 'rules', revision: 3, reason: rules.active.reason, actor: 'fixture-admin', published_at: stamp }] } });
    }
    if (path === '/audit') {
      expect(query.get('lane')).toBe('rules');
      return route.fulfill({ json: { items: [{ sequence: 2, lane: 'rules', revision: 3, action: 'publish', actor: 'fixture-admin', reason, recorded_at: stamp }] } });
    }
    return route.fulfill(forbidden);
  });
  await page.goto(target(info));
  await expect(page.getByRole('heading', { name: text.metrics.heading, exact: true })).toBeVisible();
  const metric = page.getByRole('row').filter({ hasText: text.rule.quota });
  await expect(metric.getByRole('cell', { name: new Intl.NumberFormat(info.project.metadata.locale).format(9), exact: true })).toBeVisible();
  await page.getByRole('button', { name: text.lane.rules, exact: true }).click();
  await expect(page.getByLabel(text.rules.state.replace('{rule}', text.rule.quota), { exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: text.workflow.saveDraft, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: text.lane.history, exact: true }).click();
  await expect(page.getByText('Fixture: initial policy', { exact: true })).toBeVisible();
  await expect(page.getByText(reason, { exact: true })).toBeVisible();
});

test('removes a lane draft when the server revokes its permission', async ({ page }, info) => {
  const { accessGuard: text } = messages(info);
  await mockPolicy(page, (route, request, path) => path === '/rules' && request.method() === 'GET'
    ? route.fulfill({ json: rules })
    : route.fulfill(forbidden));
  await page.goto(target(info));
  const quota = page.getByLabel(text.rules.state.replace('{rule}', text.rule.quota), { exact: true });
  await quota.selectOption('off');
  await page.getByRole('button', { name: text.workflow.saveDraft, exact: true }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(quota).toHaveCount(0);
});

test('reloads the current revision before retrying an edit rejected as stale', async ({ page }, info) => {
  const { accessGuard: text } = messages(info);
  const otherRule = (row) => row.category === category && row.rule === 'network';
  const updated = { ...config, rules: config.rules.map((row) => otherRule(row) ? { ...row, mode: 'off' } : row) };
  let lane = rules;
  const writes = [];
  await mockPolicy(page, (route, request, path) => {
    if (path === '/rules' && request.method() === 'GET') return route.fulfill({ json: lane });
    if (path !== '/rules/draft') return route.fulfill(forbidden);
    const body = request.postDataJSON();
    writes.push({ body, key: request.headers()['idempotency-key'] });
    if (writes.length === 1) {
      lane = { active: { ...rules.active, revision: 4, configuration: updated } };
      return route.fulfill({ status: 409, json: { code: 'conflict' } });
    }
    lane = { ...lane, draft: { revision: 9, base_revision: 4, updated_at: stamp, configuration: body.configuration } };
    return route.fulfill({ json: lane });
  });

  await page.goto(target(info));
  const quota = page.getByLabel(text.rules.state.replace('{rule}', text.rule.quota), { exact: true });
  const network = page.getByLabel(text.rules.state.replace('{rule}', text.rule.network), { exact: true });
  const save = page.getByRole('button', { name: text.workflow.saveDraft, exact: true });
  await quota.selectOption('off');
  await save.click();
  await expect(page.getByRole('alert').filter({ hasText: text.conflict })).toBeVisible();
  await expect(quota).toHaveValue('off');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: text.reload, exact: true }).click();
  await expect(quota).toHaveValue('shadow');
  await expect(network).toHaveValue('off');
  await quota.selectOption('off');
  await save.click();
  await expect(page.getByRole('button', { name: text.workflow.preview, exact: true })).toBeEnabled();
  expect(writes.map(({ body }) => body.expected_revision)).toEqual([3, 4]);
  expect(writes[1].body.configuration.rules.find((row) => otherRule(row))?.mode).toBe('off');
  expect(writes[0].key === writes[1].key).toBe(false);
});
