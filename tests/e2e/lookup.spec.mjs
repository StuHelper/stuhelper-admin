import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = info => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
const base = 'http://127.0.0.1:18786';
const any = { school: '*', group: '*', module: '*' };
const school = { ...any, school: 'school-1' };
const activeDomains = ['profiles', 'verification', 'catalog', 'reviews', 'resources', 'billing', 'groups'];
const self = 'aHR0cHM6Ly9pZC5leGFtcGxl:b3BlcmF0b3I';
const other = 'aHR0cHM6Ly9pZC5leGFtcGxl:b3RoZXI';
const record = (id, source, fields, current = true) => ({ id, subject: 'user-7', scope: school, source, current, changed_at: '2026-11-01T02:00:00Z', fields });
const candidate = (account, extra = {}) => ({ account, source: 'verification', current: true, changed_at: '2026-10-01T00:00:00Z', scope: school, label: [{ name: 'name', category: 'identity', value: '张*', masked: true }], ...extra });

function capabilities(scope = any) {
  return {
    scope,
    allowed_domains: activeDomains,
    available_domains: activeDomains,
    allowed_fields_by_domain: Object.fromEntries(activeDomains.map(domain => [domain, ['identity', 'material']])),
    available_kinds: ['name', 'student_id', 'staff_id', 'qq', 'account'],
    audit_readable: true,
    bot_enabled: false,
  };
}

async function select(page, id, label) {
  await page.locator('.ant-form-item').filter({ has: page.locator(`#${id}`) }).locator('.ant-select-selector').click();
  await page.locator('.ant-select-dropdown:visible').getByTitle(label, { exact: true }).click();
}
async function open(page, info, tab) {
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await page.getByRole('tab', { name: tab, exact: true }).click();
}

async function server(page, options = {}) {
  const state = { queries: [], audits: [], capabilities: [] };
  await page.route('**/api/v1/information-query/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    if (path.endsWith('/capabilities')) {
      state.capabilities.push(body);
      return route.fulfill({ headers: options.account ? { 'StuHelper-Account-Key': options.account } : {}, json: options.capabilities ?? capabilities() });
    }
    if (path.endsWith('/users/search')) {
      const account = body.query === 'me' ? self : other;
      return route.fulfill({ json: { items: [{ account, nickname: body.query, short_id: body.query }], has_more: false } });
    }
    if (path.endsWith('/audit/query')) {
      state.audits.push(body);
      return route.fulfill({ json: options.auditPage ? await options.auditPage(body) : { items: options.audits ?? [], next_cursor: '' } });
    }
    state.queries.push(body);
    if (options.queryStatus) return route.fulfill({ status: options.queryStatus, json: { code: 'forbidden' } });
    const pages = options.pages ?? [{ groups: [], next_cursor: '', unavailable_domains: [] }];
    return route.fulfill({ json: pages[Math.min(state.queries.length - 1, pages.length - 1)] });
  });
  return state;
}

test('groups records by candidate across pages in the default scope with no reason', async ({ page }, info) => {
  const { common, lookup: l, userSearch } = catalogue(info);
  const person = candidate(other);
  const first = { groups: [{ has_more: true, candidate: person, items: [record('p1', 'profiles', [{ name: 'phone', category: 'identity', value: '138****2046', masked: true }])] }], next_cursor: 'c1', unavailable_domains: ['groups'] };
  const second = { groups: [{ has_more: false, candidate: person, items: [record('r1', 'reviews', [{ name: 'count', category: 'business', value: '12', masked: false }], false)] }], next_cursor: '', unavailable_domains: ['groups'] };
  const state = await server(page, { pages: [first, second] });
  await open(page, info, userSearch.advanced);
  const submit = page.getByRole('button', { name: l.submit, exact: true });
  await page.getByLabel(l.value, { exact: true }).fill('张三');
  await page.getByRole('checkbox', { name: l.domainNames.billing, exact: true }).uncheck();
  await page.getByRole('checkbox', { name: l.categories.identity, exact: true }).check();
  await submit.click();
  await expect(page.getByText('138****2046')).toBeVisible();
  await expect(page.getByText(l.incomplete.replace('{domains}', l.domainNames.groups), { exact: true })).toBeVisible();
  await expect(page.getByText(person.account, { exact: true })).toHaveCount(0);
  expect(state.queries[0]).toEqual({ kind: 'name', value: '张三', domains: ['profiles', 'verification', 'reviews', 'resources', 'groups'], fields: ['identity'], limit: 50 });
  await page.getByRole('button', { name: common.loadMore, exact: true }).click();
  await expect(page.getByText(l.historical, { exact: true })).toBeVisible();
  await expect(page.getByText(l.candidate, { exact: true })).toHaveCount(1);
  expect(state.queries[1]).toEqual({ ...state.queries[0], after: 'c1' });
});

test('people with the same name stay separate and a past QQ binding is marked historical', async ({ page }, info) => {
  const { lookup: l, userSearch } = catalogue(info);
  const pages = [{ groups: [
    { has_more: false, candidate: candidate(self, { source: 'onebot' }), items: [] },
    { has_more: false, candidate: candidate(other, { source: 'onebot', current: false }), items: [] },
  ], next_cursor: '', unavailable_domains: [] }];
  const state = await server(page, { pages });
  await open(page, info, userSearch.advanced);
  await select(page, 'lookup-kind', l.kinds.qq);
  await page.getByLabel(l.value, { exact: true }).fill('12345678');
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  const results = page.getByRole('list', { name: l.results });
  await expect(results.getByText(l.candidate, { exact: true })).toHaveCount(2);
  await expect(results.getByText(l.historical, { exact: true })).toHaveCount(1);
  expect(state.queries[0].kind).toBe('qq');
});

test('a refused lookup shows the permission error and keeps nothing on screen', async ({ page }, info) => {
  const { lookup: l, userSearch, errors } = catalogue(info);
  await server(page, { queryStatus: 403 });
  await open(page, info, userSearch.advanced);
  await page.getByLabel(l.value, { exact: true }).fill('10001');
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  await expect(page.getByText(errors.forbidden, { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: l.results })).toHaveCount(0);
});

const audit = ({ id = 'audit-fixture', actor = other, count = 3 } = {}) => ({ id, actor, request_id: 'req-1', scope: any, channel: 'admin', target_group: '', action: 'query', result: 'success', count, targets: [self], fields: ['identity'], basis: [], created_at: '2026-11-08T01:00:00Z' });

test('the query log searches by selected user and lists results without a purpose or scope', async ({ page }, info) => {
  const { audit: a, lookup: l, userSearch } = catalogue(info);
  const state = await server(page, { audits: [audit()] });
  await open(page, info, l.auditTab);
  await page.getByRole('searchbox', { name: a.actor, exact: true }).fill('Other User');
  await page.getByRole('searchbox', { name: a.actor, exact: true }).press('Enter');
  await page.getByRole('button', { name: userSearch.select, exact: true }).click();
  await page.getByRole('button', { name: a.applyFilters, exact: true }).click();
  await expect(page.getByText(l.auditCount.replace('{count}', new Intl.NumberFormat(info.project.metadata.locale).format(3)), { exact: true })).toBeVisible();
  await expect(page.getByText(other, { exact: true })).toHaveCount(0);
  expect(state.audits[0]).toEqual({ actor: other, after: '', limit: 50 });
});

test('batch preview sends only leads in the default scope and removes the result after denial', async ({ page }, info) => {
  const { lookup: l, userSearch } = catalogue(info);
  const requests = [];
  await server(page);
  await page.route('**/api/v1/information-query/preview', async route => {
    const body = route.request().postDataJSON();
    requests.push(body);
    if (requests.length > 1) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    return route.fulfill({ json: {
      entries: body.values.map((value, index) => ({ index, value, candidates: [], has_more_candidates: false })),
      truncated: false, unavailable_domains: [],
    } });
  });
  await open(page, info, userSearch.advanced);
  await page.getByRole('checkbox', { name: l.batch }).check();
  await page.locator('#lookup-leads').fill('Synthetic Alpha\nSynthetic Beta');
  const submit = page.getByRole('button', { name: l.batch, exact: true });
  await submit.click();
  const first = page.locator('li bdi').filter({ hasText: 'Synthetic Alpha' });
  await expect(first).toBeVisible();
  expect(requests[0]).toMatchObject({ kind: 'name', values: ['Synthetic Alpha', 'Synthetic Beta'] });
  expect(Object.keys(requests[0]).toSorted()).toEqual(['domains', 'kind', 'values']);
  await submit.click();
  await expect(first).toHaveCount(0);
  await expect(page.locator('#lookup-leads')).toHaveValue('Synthetic Alpha\nSynthetic Beta');
});

test('catalog is optional for self in one school and clears when the search target changes', async ({ page }, info) => {
  const { lookup: l, userSearch, errors } = catalogue(info);
  await schoolSession(page, 'school-1');
  const state = await server(page, { account: self, capabilities: capabilities(school) });
  await open(page, info, userSearch.advanced);
  const catalog = page.getByRole('checkbox', { name: l.domainNames.catalog, exact: true });
  await expect(catalog).toBeDisabled();
  await select(page, 'lookup-kind', userSearch.selected);
  async function person(value) {
    const input = page.locator('#lookup-selected-user');
    await input.fill(value);
    await input.press('Enter');
    await page.getByRole('button', { name: userSearch.select, exact: true }).click();
  }
  await person('me');
  await expect(catalog).toBeEnabled();
  await catalog.check();
  await page.getByRole('button', { name: userSearch.change, exact: true }).click();
  await person('other');
  await expect(catalog).toBeDisabled();
  await expect(catalog).not.toBeChecked();
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  await expect.poll(() => state.queries.length).toBe(1);
  expect(state.queries[0].domains).not.toContain('catalog');
  expect(state.queries[0].value).toBe(other);
  await page.route('**/api/v1/information-query/query', route => route.fulfill({ status: 403, json: { code: 'forbidden', reason: 'catalog_self_only', domain: 'catalog' } }));
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  await expect(page.getByRole('alert').getByText(errors.catalog_self_only, { exact: true })).toBeVisible();
});

test('business lookup defaults to authorized installed domains', async ({ page }, info) => {
  const { lookup: l, userSearch } = catalogue(info);
  const state = await server(page, { capabilities: {
    ...capabilities(school), allowed_domains: ['profiles', 'groups'], available_domains: ['profiles', 'reviews'],
    allowed_fields_by_domain: { profiles: ['identity'] }, available_kinds: ['name', 'account'],
  } });
  await open(page, info, userSearch.advanced);
  await expect(page.getByRole('checkbox', { name: l.domainNames.profiles, exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: l.domainNames.groups, exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: l.domainNames.reviews, exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: l.categories.document, exact: true })).toBeDisabled();
  await page.locator('#lookup-value').fill('Synthetic lookup');
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  expect(state.capabilities).toEqual([{}]);
  expect(state.queries).toMatchObject([{ domains: ['profiles'], fields: [] }]);
});

test('an old audit continuation cannot change a newly applied filter', async ({ page }, info) => {
  const { audit: a, lookup: l, common } = catalogue(info);
  let releaseOld;
  let signalRead;
  const oldPageHeld = new Promise(resolve => { releaseOld = resolve; });
  const firstRead = new Promise(resolve => { signalRead = resolve; });
  const state = await server(page, { auditPage: async ({ after, action }) => {
    if (after) {
      signalRead();
      await oldPageHeld;
      return { items: [audit({ id: 'late', count: 9 })], next_cursor: 'old-cursor' };
    }
    return action === 'query'
      ? { items: [audit({ id: 'first', count: 2 })], next_cursor: 'next-a' }
      : { items: [audit({ id: 'latest', count: 4 })], next_cursor: '' };
  } });
  const count = n => l.auditCount.replace('{count}', new Intl.NumberFormat(info.project.metadata.locale).format(n));
  await open(page, info, l.auditTab);
  await select(page, 'lookup-audit-action', l.auditActions.query);
  const search = page.getByRole('button', { name: a.applyFilters, exact: true });
  await search.click();
  await expect(page.getByText(count(2), { exact: true })).toBeVisible();
  const more = page.getByRole('button', { name: common.loadMore, exact: true });
  await more.click();
  await firstRead;
  await expect(more).toBeDisabled();
  await select(page, 'lookup-audit-action', l.auditActions.audit_query);
  await search.click();
  await expect(page.getByText(count(4), { exact: true })).toBeVisible();
  releaseOld();
  await expect(more).toHaveCount(0);
  await expect(page.getByText(count(9), { exact: true })).toHaveCount(0);
  expect(state.audits.map(({ action, after }) => [action, after])).toEqual([
    ['query', ''], ['query', 'next-a'], ['audit.query', ''],
  ]);
});
