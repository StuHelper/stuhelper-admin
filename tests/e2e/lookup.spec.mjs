import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
function fill(text, values) {
  let out = text;
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value);
  return out;
}
const base = 'http://127.0.0.1:18786';
const any = { school: '*', group: '*', module: '*' };
const record = (id, source, fields, current = true) => ({ id, subject: 'user-7', scope: { school: 'school-1', group: '*', module: '*' }, source, current, changed_at: '2026-11-01T02:00:00Z', fields });

const activeDomains = ['profiles', 'verification', 'catalog', 'reviews', 'resources', 'billing', 'groups'];
function capabilities(scope) {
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

// Information query server following the information-query contract.
async function server(page, options = {}) {
  const state = { queries: [], audits: [], scopes: [] };
  await page.route('**/api/v1/information-query/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const body = request.postDataJSON();
    if (path.endsWith('/capabilities')) {
      state.scopes.push(body.scope);
      const props = options.capabilities?.(body.scope) ?? capabilities(body.scope);
      return route.fulfill({ headers: options.account ? { 'StuHelper-Account-Key': options.account } : {}, json: props });
    }
    if (path.endsWith('/audit/query')) {
      state.audits.push(body);
      if (options.auditPage) return route.fulfill({ json: await options.auditPage(body) });
      if (options.auditStatus) return route.fulfill({ status: options.auditStatus, json: { code: options.auditStatus === 403 ? 'forbidden' : 'unavailable' } });
      return route.fulfill({ json: { items: options.audits ?? [], next_cursor: '' } });
    }
    state.queries.push(body);
    if (options.queryStatus) return route.fulfill({ status: options.queryStatus, json: { code: options.queryStatus === 403 ? 'forbidden' : 'unavailable' } });
    const pages = options.pages ?? [{ groups: [], next_cursor: '', unavailable_domains: [] }];
    return route.fulfill({ json: pages[Math.min(state.queries.length - 1, pages.length - 1)] });
  });
  return state;
}

const candidate = (account, extra = {}) => ({ account, source: 'verification', current: true, changed_at: '2026-10-01T00:00:00Z', scope: { school: 'school-1', group: '*', module: '*' }, label: [{ name: 'name', category: 'identity', value: '张*', masked: true }], ...extra });

test('a lookup states its purpose, groups records by candidate and continues a candidate on the next page', async ({ page }, info) => {
  const all = catalogue(info); const l = all.lookup;
  const person = candidate('https://id.example|user-7');
  const first = { groups: [{ has_more: true, candidate: person, items: [record('p1', 'profiles', [{ name: 'phone', category: 'identity', value: '138****2046', masked: true }])] }], next_cursor: 'c1', unavailable_domains: ['groups'] };
  const second = { groups: [{ has_more: false, candidate: person, items: [record('r1', 'reviews', [{ name: 'count', category: 'business', value: '12', masked: false }], false)] }], next_cursor: '', unavailable_domains: ['groups'] };
  const state = await server(page, { pages: [first, second] });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  const submit = page.getByRole('button', { name: l.submit, exact: true });
  await page.getByLabel(l.value, { exact: true }).fill('张三');
  await expect(submit).toBeDisabled();
  await select(page, 'lookup-purpose', l.purposes.support);
  await page.locator('#lookup-ticket').fill('Ticket 2041');
  await expect(submit).toBeDisabled();
  await page.locator('#lookup-ticket').fill('OPS-2041');
  const kind = page.locator('.ant-form-item').filter({ hasText: l.kind }).locator('.ant-select-selector');
  await kind.click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(l.kinds.staff_id, { exact: true }).click();
  await expect(submit).toBeDisabled();
  await page.locator('#lookup-school').fill('school-1');
  await expect(submit).toBeEnabled();
  await kind.click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(l.kinds.name, { exact: true }).click();
  await page.locator('#lookup-school').fill('*');
  await page.getByRole('checkbox', { name: l.domainNames.billing, exact: true }).uncheck();
  await page.getByRole('checkbox', { name: l.categories.identity, exact: true }).check();
  await submit.click();
  await expect(page.getByText('138****2046')).toBeVisible();
  await expect(page.getByText(fill(l.linkedBy, { source: l.sources.verification }), { exact: false })).toBeVisible();
  await expect(page.getByText(fill(l.incomplete, { domains: l.domainNames.groups }), { exact: true })).toBeVisible();
  expect(state.queries[0]).toEqual({ kind: 'name', value: '张三', scope: any, domains: ['profiles', 'verification', 'reviews', 'resources', 'groups'], fields: ['identity'], purpose: 'support', ticket_reference: 'OPS-2041', limit: 50 });

  await page.getByRole('button', { name: all.common.loadMore, exact: true }).click();
  await expect(page.getByText(l.historical, { exact: true })).toBeVisible();
  // The second page continues the same person, so one candidate holds both records.
  await expect(page.getByText(l.candidate, { exact: true })).toHaveCount(1);
  expect(state.queries[1]).toEqual({ ...state.queries[0], after: 'c1' });
  await expect(page.getByRole('button', { name: all.common.loadMore, exact: true })).toHaveCount(0);
});

test('people with the same name stay separate and a past QQ binding is marked historical', async ({ page }, info) => {
  const l = catalogue(info).lookup;
  const pages = [{ groups: [
    { has_more: false, candidate: candidate('https://id.example|user-7', { source: 'onebot', label: [] }), items: [] },
    { has_more: false, candidate: candidate('https://id.example|user-9', { source: 'onebot', current: false, label: [] }), items: [] },
  ], next_cursor: '', unavailable_domains: [] }];
  const state = await server(page, { pages });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await page.locator('.ant-form-item').filter({ hasText: l.kind }).locator('.ant-select-selector').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(l.kinds.qq, { exact: true }).click();
  await page.getByLabel(l.value, { exact: true }).fill('12345678');
  await select(page, 'lookup-purpose', l.purposes.investigation);
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  const results = page.getByRole('list', { name: l.results });
  await expect(results.getByText(l.candidate, { exact: true })).toHaveCount(2);
  await expect(results.getByText(l.historical, { exact: true })).toHaveCount(1);
  await expect(results.getByText(l.noRecords, { exact: true })).toHaveCount(2);
  expect(state.queries[0].kind).toBe('qq');
});

test('a refused lookup shows the reason and keeps nothing on screen', async ({ page }, info) => {
  const all = catalogue(info); const l = all.lookup;
  await server(page, { queryStatus: 403 });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await page.getByLabel(l.value, { exact: true }).fill('10001');
  await select(page, 'lookup-purpose', l.purposes.support);
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  await expect(page.getByText(all.errors.forbidden, { exact: true })).toBeVisible();
  await expect(page.getByRole('list', { name: l.results })).toHaveCount(0);
});

test('the query log needs a purpose and lists what each query returned', async ({ page }, info) => {
  const all = catalogue(info); const l = all.lookup;
  const entry = { id: '9', actor: 'admin-1', request_id: 'req-1', purpose: 'support', ticket_reference: 'OPS-2041', scope: any, channel: 'admin', target_group: '', action: 'query', result: 'success', count: 3, targets: ['user-7'], fields: ['identity'], basis: [], created_at: '2026-11-08T01:00:00Z' };
  const state = await server(page, { audits: [entry] });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await page.getByRole('tab', { name: l.auditTab }).click();
  const search = page.getByRole('button', { name: all.common.search, exact: true });
  await expect(search).toBeDisabled();
  await select(page, 'lookup-audit-purpose', l.purposes.compliance);
  await page.locator('#lookup-audit-ticket').fill('OPS-051');
  await expect(search).toBeDisabled();
  await page.locator('#lookup-audit-ticket').fill('OPS-51');
  await page.locator('#lookup-audit-actor').fill('admin-1');
  await page.locator('#lookup-audit-target').fill('user-7');
  await select(page, 'lookup-audit-action', l.auditActions.query);
  await select(page, 'lookup-audit-result', all.audit.results.success);
  await select(page, 'lookup-audit-channel', l.auditChannels.admin);
  await search.click();
  await expect(page.getByText('admin-1')).toBeVisible();
  await expect(page.getByText(fill(l.auditCount, { count: new Intl.NumberFormat(info.project.metadata.locale).format(3) }), { exact: true })).toBeVisible();
  expect(state.audits[0]).toEqual({
    scope: any, purpose: 'compliance', ticket_reference: 'OPS-51', actor: 'admin-1', target: 'user-7',
    action: 'query', result: 'success', channel: 'admin', after: '', limit: 50,
  });
});

test('batch preview sends only the scoped leads and removes the result after denial', async ({ page }, info) => {
  const l = catalogue(info).lookup;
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
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await page.getByRole('checkbox', { name: l.batch }).check();
  await page.locator('#lookup-leads').fill('Synthetic Alpha\nSynthetic Beta');
  const submit = page.getByRole('button', { name: l.batch, exact: true });
  await submit.click();
  const first = page.locator('li bdi').filter({ hasText: 'Synthetic Alpha' });
  await expect(first).toBeVisible();
  expect(requests[0]).toMatchObject({ kind: 'name', scope: any, values: ['Synthetic Alpha', 'Synthetic Beta'] });
  expect(requests[0]).not.toHaveProperty('fields');
  expect(requests[0]).not.toHaveProperty('purpose');
  await submit.click();
  await expect(first).toHaveCount(0);
  await expect(page.locator('#lookup-leads')).toHaveValue('Synthetic Alpha\nSynthetic Beta');
});

test('catalog is optional for self in one school and clears when the search target changes', async ({ page }, info) => {
  const all = catalogue(info);
  const l = all.lookup;
  await schoolSession(page);
  const self = 'aHR0cHM6Ly9pZC5leGFtcGxl:b3BlcmF0b3I';
  const other = 'aHR0cHM6Ly9pZC5leGFtcGxl:b3RoZXI';
  const serverState = await server(page, { account: self });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  const catalog = page.getByRole('checkbox',{name:l.domainNames.catalog,exact:true});
  await expect(catalog).toBeDisabled();
  await expect(catalog).not.toBeChecked();
  await expect(page.getByText(all.errors.catalog_self_only,{exact:true})).toBeVisible();
  await page.locator('.ant-form-item').filter({hasText:l.kind}).locator('.ant-select-selector').click();
  await page.locator('.ant-select-dropdown:visible').getByTitle(l.kinds.account,{exact:true}).click();
  await page.locator('#lookup-value').fill(self);
  await expect(catalog).toBeDisabled();
  await page.locator('#lookup-school').fill('school');
  await expect(catalog).toBeEnabled();
  await expect(catalog).not.toBeChecked();
  await catalog.check();
  await page.locator('#lookup-value').fill(other);
  await expect(catalog).toBeDisabled();
  await expect(catalog).not.toBeChecked();
  await select(page, 'lookup-purpose', l.purposes.investigation);
  await page.getByRole('button',{name:l.submit,exact:true}).click();
  await expect.poll(()=>serverState.queries.length).toBe(1);
  expect(serverState.queries[0].domains).not.toContain('catalog');
  expect(serverState.queries[0].domains).toContain('profiles');
  await page.route('**/api/v1/information-query/query',route=>route.fulfill({status:403,json:{code:'forbidden',reason:'catalog_self_only',domain:'catalog'}}));
  await page.getByRole('button',{name:l.submit,exact:true}).click();
  await expect(page.getByRole('alert').getByText(all.errors.catalog_self_only,{exact:true})).toBeVisible();
});

test('a scoped lookup defaults to authorized installed domains and disables unavailable inputs', async ({ page }, info) => {
  const { lookup: l } = catalogue(info);
  const state = await server(page, { capabilities: scope => ({
    ...capabilities(scope), allowed_domains: ['profiles', 'groups'], available_domains: ['profiles', 'reviews'],
    allowed_fields_by_domain: { profiles: ['identity'] }, available_kinds: ['name', 'account'],
  }) });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('checkbox', { name: l.domainNames.profiles, exact: true })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: l.domainNames.groups, exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: l.domainNames.reviews, exact: true })).toBeDisabled();
  await expect(page.getByRole('checkbox', { name: l.categories.document, exact: true })).toBeDisabled();
  await expect(page.getByText(l.kindUnavailable, { exact: true })).toBeVisible();
  await page.locator('#lookup-school').fill('school-1');
  await expect.poll(() => state.scopes.at(-1)).toEqual({ ...any, school: 'school-1' });
  await page.locator('#lookup-value').fill('Synthetic lookup');
  await select(page, 'lookup-purpose', l.purposes.support);
  await page.getByRole('button', { name: l.submit, exact: true }).click();
  expect(state.queries).toMatchObject([{ domains: ['profiles'], fields: [], scope: { ...any, school: 'school-1' } }]);
});

test('an old audit continuation cannot change a newly applied scope', async ({ page }, info) => {
  const { lookup: l, common } = catalogue(info);
  let releaseOld;
  let signalRead;
  const oldPageHeld = new Promise(resolve => { releaseOld = resolve; });
  const firstRead = new Promise(resolve => { signalRead = resolve; });
  const entry = (actor) => ({
    id: actor, actor, request_id: 'req', purpose: 'compliance', scope: any, channel: 'admin', target_group: '',
    action: 'query', result: 'success', count: 0, targets: [], fields: [], basis: [], created_at: '2026-11-08T01:00:00Z',
  });
  const state = await server(page, { auditPage: async ({ after, scope }) => {
    if (after) {
      signalRead();
      await oldPageHeld;
      return { items: [entry('Late scope A')], next_cursor: 'old-cursor' };
    }
    return scope.school === 'scope-a'
      ? { items: [entry('First scope A')], next_cursor: 'next-a' }
      : { items: [entry('First scope B')], next_cursor: '' };
  } });
  await page.goto(`${base}/system/lookup?lang=${info.project.metadata.locale}`);
  await page.getByRole('tab', { name: l.auditTab }).click();
  await select(page, 'lookup-audit-purpose', l.purposes.compliance);
  await page.locator('#lookup-audit-school').fill('scope-a');
  const search = page.getByRole('button', { name: common.search, exact: true });
  await search.click();
  await expect(page.getByText('First scope A')).toBeVisible();
  const more = page.getByRole('button', { name: common.loadMore, exact: true });
  await more.click();
  await firstRead;
  await expect(more).toBeDisabled();
  await page.locator('#lookup-audit-school').fill('scope-b');
  await search.click();
  await expect(page.getByText('First scope B')).toBeVisible();
  releaseOld();
  await expect(more).toHaveCount(0);
  await expect(page.getByText('Late scope A')).toHaveCount(0);
  expect(state.audits.map(({ scope, after }) => [scope.school, after])).toEqual([
    ['scope-a', ''], ['scope-a', 'next-a'], ['scope-b', ''],
  ]);
});
