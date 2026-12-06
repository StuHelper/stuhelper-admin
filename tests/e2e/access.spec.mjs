import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = info => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
const base = 'http://127.0.0.1:18786';
const any = { school: '*', group: '*', module: '*' };
const school = { ...any, school: 'school-1' };
const issuer = 'https://accounts.fixture.invalid';
const subjectKey = subject => `${Buffer.from(issuer).toString('base64url')}:${Buffer.from(subject).toString('base64url')}`;
const account = subjectKey('admin-1');
const rootAccount = subjectKey('root');
const roleTemplate = { id: 'school', name: '学校管理', label_key: 'platform.admin.role_template.school', capabilities: ['catalog.maintain'] };
const reviewer = { id: 'reviewer', name: 'Content reviewer', capabilities: ['reviews.moderate', 'resources.review'] };

async function server(page, options = {}) {
  const state = { grants: options.grants ?? [], revision: 4, writes: [], reads: [] };
  await schoolSession(page, 'school-1', options.platformAdmin !== false);
  await page.route('**/api/v1/admin/school-options**', route => route.fulfill({ json: { default_school_id: 'school-1', items: [{ id: 'school-1', name: 'Fixture school' }] } }));
  await page.route('**/api/v1/information-query/users/search', route => {
    const { query } = route.request().postDataJSON();
    return route.fulfill({ json: { items: [{ account: query === 'Root User' ? rootAccount : account, nickname: query, short_id: 'admin-1' }], has_more: false } });
  });
  await page.route('**/api/v1/platform/admin/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = decodeURIComponent(url.pathname.replace('/api/v1/platform/admin', ''));
    if (request.method() === 'GET') {
      state.reads.push(`${path}${url.search}`);
      if (path === '/role-templates') return route.fulfill({ json: [reviewer, roleTemplate] });
      if (path === '/roles') return route.fulfill({ json: { items: [reviewer], next_cursor: '' } });
      if (path === `/administrators/${account}/effective`) {
        expect(url.search).toBe('');
        return route.fulfill({ json: {
          subject: account, revision: String(state.revision), authorization_mode: 'explicit_grants',
          grants: state.grants.map(grant => ({ ...grant, can_revoke: !options.readOnly })),
          can_grant: !options.readOnly, grant_scopes: options.readOnly ? [] : [school],
        } });
      }
      if (path === `/administrators/${rootAccount}/effective`) {
        return route.fulfill({ json: { subject: rootAccount, revision: '1', grants: [], authorization_mode: 'platform_admin_all', can_grant: false, grant_scopes: [] } });
      }
      if (path === '/operations') return route.fulfill({ json: { source: 'platform', items: options.audit ?? [], next_cursor: '', partial: !!options.missing, missing_modules: options.missing ?? [], queried_modules: ['platform', 'billing'] } });
      return route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    const body = request.postDataJSON();
    state.writes.push({ method: request.method(), path, body, key: request.headers()['idempotency-key'] });
    if (options.loseFirstWrite && state.writes.length === 1) return route.abort();
    if (body.expected_revision !== String(state.revision)) return route.fulfill({ status: 409, json: { code: 'conflict' } });
    state.revision += 1;
    state.grants = request.method() === 'PUT' ? [...state.grants, { role: reviewer, scope: body.scope }] : state.grants.filter(grant => grant.role.id !== body.role_id);
    return route.fulfill({ json: { revision: String(state.revision) } });
  });
  return state;
}

async function pickUser(page, all, label = all.userSearch.query, person = 'Synthetic Admin') {
  const input = page.getByRole('searchbox', { name: label, exact: true });
  await input.fill(person);
  await input.press('Enter');
  await page.getByRole('button', { name: all.userSearch.select, exact: true }).click();
}
async function pickRole(page) {
  await page.locator('.ant-form-item').filter({ has: page.locator('#access-grant-role') }).locator('.ant-select-selector').click();
  await page.locator('.ant-select-dropdown:visible').getByTitle(reviewer.name, { exact: true }).click();
}

test('grants and revokes a selected role in the server default scope without a reason', async ({ page }, info) => {
  const all = catalogue(info); const a = all.access; const state = await server(page);
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await pickUser(page, all);
  await expect(page.getByText(a.noGrants, { exact: true })).toBeVisible();
  await expect(page.locator('#access-grant-scope')).toHaveCount(0);
  await pickRole(page);
  await page.getByRole('button', { name: a.grant, exact: true }).click();
  await expect(page.getByText(a.granted, { exact: true })).toBeVisible();
  expect(state.writes[0]).toEqual({ method: 'PUT', path: `/administrators/${account}/grants`, key: expect.any(String), body: { role_id: 'reviewer', scope: school, expected_revision: '4' } });

  await page.getByRole('row').filter({ hasText: reviewer.name }).getByRole('button', { name: a.revoke, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Synthetic Admin', { exact: true })).toBeVisible();
  await expect(dialog.getByText(account, { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: a.confirmRevoke, exact: true }).click();
  await expect(page.getByText(a.revoked, { exact: true })).toBeVisible();
  expect(state.writes[1]).toEqual({ method: 'DELETE', path: `/administrators/${account}/grants`, key: expect.any(String), body: { role_id: 'reviewer', scope: school, expected_revision: '5' } });
});

test('a platform administrator is shown as holding every capability', async ({ page }, info) => {
  const all = catalogue(info);
  await server(page);
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await pickUser(page, all, all.userSearch.query, 'Root User');
  await expect(page.getByText(all.access.platformAdmin, { exact: true })).toBeVisible();
  await expect(page.getByText(all.access.roleTemplate.school, { exact: true })).toBeVisible();
  await expect(page.locator('#access-grant-role')).toHaveCount(0);
});

test('delegated lookup uses the server scope and independently respects read-only authorization', async ({ page }, info) => {
  const all = catalogue(info);
  const state = await server(page, { readOnly: true, platformAdmin: false, grants: [{ role: reviewer, scope: school }] });
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await pickUser(page, all);
  const grant = page.getByRole('row').filter({ hasText: reviewer.name }).filter({ hasText: 'Fixture school' });
  await expect(grant).toBeVisible();
  await expect(grant.getByRole('button', { name: all.access.revoke, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: all.access.grant, exact: true })).toHaveCount(0);
  expect(state.reads.at(-1)).toBe(`/administrators/${account}/effective`);
});

test('retrying a grant preserves its confirmed account, scope, revision and key', async ({ page }, info) => {
  const all = catalogue(info);
  const { access, common, userSearch } = all;
  const state = await server(page, { loseFirstWrite: true });
  await page.goto(`${base}/system/roles?lang=${info.project.metadata.locale}`);
  await pickUser(page, all);
  await pickRole(page);
  await page.getByRole('button', { name: access.grant, exact: true }).click();
  await expect(page.getByText(common.uncertain, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: userSearch.change, exact: true })).toBeDisabled();
  await page.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(page.getByText(access.granted, { exact: true })).toBeVisible();
  expect(state.writes).toHaveLength(2);
  expect(state.writes[1]).toEqual(state.writes[0]);
  expect(state.writes[0].path).toBe(`/administrators/${account}/grants`);
  expect(state.writes[0].body).toMatchObject({ expected_revision: '4', scope: school });
});

test('the operation log merges modules and names the modules that could not answer', async ({ page }, info) => {
  const all = catalogue(info); const u = all.audit;
  const record = { id: 'a1', source: 'billing', actor: account, action: 'refund.review', target: 'order-9', scope: any, result: 'success', created_at: '2026-11-08T01:00:00Z' };
  const state = await server(page, { audit: [record], missing: ['verification'] });
  await page.goto(`${base}/system/audit?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('cell', { name: 'order-9' })).toBeVisible();
  await expect(page.getByText(u.results.success, { exact: true })).toBeVisible();
  await expect(page.getByText(u.partial.replace('{modules}', u.sources.verification), { exact: true })).toBeVisible();
  await pickUser(page, all, u.actor);
  await page.getByRole('button', { name: u.applyFilters, exact: true }).click();
  await expect.poll(() => state.reads.at(-1)).toBe(`/operations?actor=${encodeURIComponent(account)}&limit=50`);
  await expect(page.getByText(account, { exact: true })).toHaveCount(0);
});

test('filters operation logs by an action absent from the first page', async ({ page }, info) => {
  const { audit } = catalogue(info);
  const state = await server(page);
  await page.goto(`${base}/system/audit?lang=${info.project.metadata.locale}`);
  await expect(page.getByText(audit.empty, { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: audit.action, exact: true }).fill('historical.action');
  await page.getByRole('button', { name: audit.applyFilters, exact: true }).click();
  await expect.poll(() => new URL(state.reads.at(-1), base).searchParams.get('action')).toBe('historical.action');
});

test.describe('operation log time zone', () => {
  test.use({ timezoneId: 'UTC' });

  test('submits audit dates as instants in the application time zone', async ({ page }, info) => {
    const { audit: u, common } = catalogue(info);
    const state = await server(page);
    await page.goto(`${base}/system/audit?lang=${info.project.metadata.locale}`);
    const from = page.locator('#audit-from');
    await from.click();
    await from.fill('2026-12-02 02:31:09');
    await from.press('Enter');
    await page.getByRole('button', { name: u.applyFilters, exact: true }).click();
    await expect.poll(() => new URL(state.reads.at(-1), base).searchParams.get('from'))
      .toBe('2026-12-01T18:31:09.000Z');
    await expect(page.getByText(common.timeZoneInput.replace('{zone}', 'Asia/Shanghai'), { exact: true })).toHaveCount(2);
  });
});
