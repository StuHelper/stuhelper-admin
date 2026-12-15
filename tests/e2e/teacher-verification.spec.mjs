import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { answerConfirmation, expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
function fill(text, values) {
  let out = text;
  for (const [key, value] of Object.entries(values)) out = out.replaceAll(`{${key}}`, value);
  return out;
}
const list = (info, values) => new Intl.ListFormat(info.project.metadata.locale, { style: 'long', type: 'conjunction' }).format(values);
const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const school = { id: 'school', name: 'Demo University', enabled: true, methods: ['manual_material_review'], notice_version: 'v1', opening_date: '2026-09-01', newcomer_days: 30, email_domain: 'demo.edu', material_types: ['staff_card'], revision: 1 };
const application = { id: 'ta', school_id: 'school', method: 'manual_material_review', stage: 'unknown', kind: 'teacher', state: 'pending_review', revision: 5, created_at: '2026-11-01T00:00:00Z', updated_at: '2026-11-02T00:00:00Z', expires_at: '2026-12-01T00:00:00Z', credential_id: '', result_code: '' };
const form = { name: 'Lin Wei', organization: 'School of Computing', email: 'lin@demo.edu', material_type: 'staff_card', material_ids: ['m1'], disclosures: ['teacher'], revision: 5 };
const teacher = (id, name) => ({ id, kind: 'teacher', name, school_id: 'school', credits: null, aliases: [], revision: 1, updated_at: '2026-10-27T00:00:00Z' });
const credential = { id: 'tc', school_id: 'school', teacher_ids: ['p1'], state: 'active', revision: 2, verified_at: '2026-11-01T00:00:00Z', expires_at: null, source: 'manual_material_review', note: '', disclosures: ['teacher', 'organization'] };
const user = {
  account: ['https://id.example.invalid', 'synthetic-teacher'].map((part) => Buffer.from(part).toString('base64url')).join(':'),
  nickname: 'Synthetic Teacher',
  short_id: 'ab1234cd',
  school: school.name,
};
// One transparent PNG pixel as the photographed evidence.
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

// Verification and catalog servers following the contracts. Writes are recorded with their idempotency keys.
async function server(page) {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?*', (route) => route.fulfill({ json: { items: [] } }));
  const state = { writes: [], searches: [], userQueries: [], credentialQueries: [] };
  await page.route('**/api/v1/information-query/users/search', (route) => {
    state.userQueries.push(route.request().postDataJSON());
    return route.fulfill({ json: { items: [user], has_more: false } });
  });
  await page.route('**/api/v1/catalog/admin/objects**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/lookup')) return route.fulfill({ json: { items: [teacher('p1', 'Prof. Lin')], missing_ids: [] } });
    state.searches.push(Object.fromEntries(url.searchParams));
    const q = url.searchParams.get('q') ?? '';
    const items = [teacher('p1', 'Prof. Lin'), teacher('p2', 'Dr. Zhao')].filter((item) => !q || item.name.includes(q) || q === 'Lin Wei');
    return route.fulfill({ json: { items, next: '' } });
  });
  await page.route('**/api/v1/**verification/**', async (route) => {
    const request = route.request();
    const { pathname: path, searchParams } = new URL(request.url());
    if (request.method() === 'GET') {
      if (path === '/api/v1/admin/verification/access') return route.fulfill({ json: { allowed: true } });
      if (path === '/api/v1/verification/schools') return route.fulfill({ json: [school] });
      if (path === '/api/v1/admin/verification/schools/school/teacher-applications') return route.fulfill({ json: state.reviewed ? [] : [application] });
      if (path === '/api/v1/admin/verification/applications/ta/teacher-form') return route.fulfill({ json: form });
      if (path === '/api/v1/verification/materials/m1') return route.fulfill({ body: pixel, contentType: 'image/png' });
      if (path === '/api/v1/admin/verification/teacher-credentials') {
        const owner = searchParams.get('owner');
        const schoolId = searchParams.get('school_id');
        state.credentialQueries.push({ owner, schoolId });
        return route.fulfill({ json: owner === user.account && schoolId === school.id ? [credential] : [] });
      }
      if (path === '/api/v1/admin/verification/teacher-credentials/tc') return route.fulfill({ json: credential });
      return route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    const body = request.postDataJSON();
    state.writes.push({ path, body, key: request.headers()['idempotency-key'] });
    if (path.endsWith('/teacher-review')) {
      state.reviewed = true;
      const decisions = { approve: 'approved', reject: 'rejected', supplement: 'supplement_required' };
      return route.fulfill({ json: { ...application, state: decisions[body.decision], revision: 6 } });
    }
    if (path.endsWith('/revoke')) return route.fulfill({ json: { ...credential, state: 'revoked', revision: 3 } });
    return route.fulfill({ status: 404, json: { code: 'not_found' } });
  });
  return state;
}

test('approving a teacher application binds the chosen catalog teacher profiles', async ({ page }, info) => {
  const all = catalogue(info); const v = all.teacherVerification; const state = await server(page);
  await page.goto(`${base}/verification/teachers?lang=${info.project.metadata.locale}`);
  await page.getByRole('row').filter({ hasText: all.verification.states.pending_review }).getByRole('button', { name: all.verification.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  await expect(drawer.getByText('School of Computing', { exact: true })).toBeVisible();
  await expect(drawer.getByText(v.disclosure.teacher, { exact: true })).toBeVisible();
  await expect(drawer.getByRole('img', { name: fill(all.verification.material, { index: '1' }) })).toBeVisible();
  // The search starts with the applicant's name in the applicant's school.
  await expect.poll(() => state.searches[0]).toMatchObject({ kind: 'teacher', school_id: 'school', q: 'Lin Wei' });
  const approve = drawer.getByRole('button', { name: all.verification.approve, exact: true });
  await expect(approve).toBeDisabled();
  await expect(drawer.getByRole('button', { name: all.verification.reject, exact: true })).toBeEnabled();
  const profiles = drawer.getByRole('combobox', { name: v.profiles, exact: true });
  await drawer.locator('.ant-form-item').filter({ hasText: v.profiles }).locator('.ant-select-selector').click();
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle('Prof. Lin').click();
  await profiles.press('Escape');
  await expect(profiles).toHaveAttribute('aria-expanded', 'false');
  await approve.click();
  await expect(page.getByText(v.done.approve, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{
    path: '/api/v1/admin/verification/applications/ta/teacher-review',
    key: expect.stringMatching(/\S/),
    body: { decision: 'approve', revision: 5, teacher_ids: ['p1'], expires_at: null },
  }]);
  await expect(page.getByText(v.empty, { exact: true })).toBeVisible();
});

test('returning a teacher application for more materials binds no profiles', async ({ page }, info) => {
  const all = catalogue(info); const v = all.teacherVerification; const state = await server(page);
  await page.goto(`${base}/verification/teachers?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: all.verification.review, exact: true }).click();
  const drawer = page.locator('.ant-drawer-content');
  const supplement = drawer.getByRole('button', { name: all.verification.supplement, exact: true });
  await expect(supplement).toBeEnabled();
  await expect(drawer.getByLabel(all.verification.note)).toHaveCount(0);
  await supplement.click();
  await expect(page.getByText(v.done.supplement, { exact: true })).toBeVisible();
  expect(state.writes).toEqual([{
    path: '/api/v1/admin/verification/applications/ta/teacher-review',
    key: expect.stringMatching(/\S/),
    body: { decision: 'supplement', revision: 5 },
  }]);
});

test('a teacher qualification found by selecting an account can be revoked by revision', async ({ page }, info) => {
  const all = catalogue(info); const v = all.teacherVerification; const state = await server(page);
  await page.goto(`${base}/verification/teachers?lang=${info.project.metadata.locale}`);
  await page.getByRole('tab', { name: v.tabs.credentials, exact: true }).click();
  const query = page.getByRole('searchbox', { name: all.userSearch.query });
  await query.fill(user.short_id);
  await query.press('Enter');
  const candidate = page.getByRole('listitem').filter({ hasText: user.nickname });
  await candidate.getByRole('button', { name: all.userSearch.select, exact: true }).click();
  await expect(page.getByText('Prof. Lin', { exact: true })).toBeVisible();
  await expect(page.getByText(list(info, [v.disclosure.teacher, v.disclosure.organization]), { exact: true })).toBeVisible();
  expect(state.userQueries).toEqual([{ query: user.short_id, mode: 'selector' }]);
  expect(state.credentialQueries).toEqual([{ owner: user.account, schoolId: school.id }]);
  await expect(page.getByText(user.account, { exact: true })).toHaveCount(0);
  const revoke = page.getByRole('button', { name: all.verification.revoke, exact: true });
  await expect(revoke).toBeEnabled();
  await expect(page.getByLabel(all.common.reason)).toHaveCount(0);
  await revoke.click();
  await answerConfirmation(page, all.common.confirm);
  await expect(page.getByText(v.revoked, { exact: true })).toBeVisible();
  await expect(page.getByText(all.verification.states.revoked, { exact: true })).toBeVisible();
  await expect(revoke).toHaveCount(0);
  expect(state.writes).toEqual([{
    path: '/api/v1/admin/verification/teacher-credentials/tc/revoke',
    key: expect.stringMatching(/\S/),
    body: { revision: 2 },
  }]);
});

test('school selection delegates codes names and aliases to the server', async ({ page }, info) => {
  const all = catalogue(info);
  await server(page);
  const queries = [];
  await page.route('**/api/v1/verification/schools?**', route => {
    const q = new URL(route.request().url()).searchParams.get('q');
    if (q) queries.push(q);
    return route.fulfill({ json: q === '99999' ? [] : [school] });
  });
  await page.goto(`${base}/verification/teachers?lang=${info.project.metadata.locale}`);
  const input = page.getByRole('combobox', { name: all.common.school });
  for (const q of ['4111010006', '10006', '北京航空航天大学', '北航', '99999']) {
    await input.fill(q);
    await expect.poll(() => queries.at(-1)).toBe(q);
    const option = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option');
    await expect(option).toHaveCount(q === '99999' ? 0 : 1);
    if (q !== '99999') await expect(option).toHaveText(school.name);
  }
});
