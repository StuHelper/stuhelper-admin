import fs from 'node:fs';
import path from 'node:path';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_CANDIDATES_ORIGIN ?? 'http://127.0.0.1:18786';
const schools = [
  { id: 'hidden-campus-alpha', name: 'Alpha University' },
  { id: 'hidden-campus-beta', name: 'Beta University' },
];
test.setTimeout(60_000);

const copy = (locale) => JSON.parse(
  fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/page.json`, 'utf8'),
);

test('school scope starts at the server default and switches only to a named authorized candidate', async ({ page }, info) => {
  await schoolSession(page, 'unavailable-session-school', false);
  const readSchools = [];
  await page.route('**/api/v1/admin/school-options?**', route => {
    expect(new URL(route.request().url()).searchParams.get('capability')).toBe('catalog.maintain');
    return route.fulfill({ json: { items: schools, default_school_id: schools[1].id } });
  });
  await page.route('**/api/v1/catalog/admin/schools/**', (route) => route.fulfill({ status: 403, json: { code: 'forbidden' } }));
  await page.route('**/api/v1/catalog/admin/objects?**', (route) => {
    const req = new URL(route.request().url());
    const school = req.searchParams.get('school_id');
    if (req.searchParams.get('kind') === 'term') readSchools.push(school);
    return route.fulfill({ json: { items: [], next: '' } });
  });
  const locale = info.project.metadata.locale;
  await page.goto(`${base}/catalog/timetable?lang=${locale}`);
  await expect(page.getByRole('heading', { name: copy(locale).timetable.title, exact: true })).toBeVisible({ timeout: 25_000 });
  const screenshot = async (dir, suffix) => {
    if (dir) await page.screenshot({ animations: 'disabled', path: path.join(dir, info.project.name + '-' + suffix + '.png') });
  };
  await screenshot(process.env.STUHELPER_CANDIDATES_BEFORE, 'school-before');
  const picker = page.getByRole('combobox', { name: copy(locale).common.school, exact: true });
  await expect(picker).toBeVisible();
  await expect.poll(() => readSchools).toEqual([schools[1].id]);
  await expect(page.getByText(schools[1].name, { exact: true })).toBeVisible();
  await picker.press('ArrowDown');
  await expect(page.getByText(schools[0].name, { exact: true })).toBeVisible();
  await screenshot(process.env.STUHELPER_CANDIDATES_AFTER, 'school-options');
  await picker.fill('Alpha');
  await page.getByText(schools[0].name, { exact: true }).click();
  await expect.poll(() => readSchools).toEqual([schools[1].id, schools[0].id]);
  await expect(page.locator('.ant-select').filter({ has: picker }).locator('.ant-select-selection-item')).toHaveText(schools[0].name);
  await expect(page.getByText(schools[0].id, { exact: true })).toHaveCount(0);
});

test('school authorization failure never loads the community school', async ({ page }, info) => {
  await schoolSession(page, 'unavailable-session-school', false);
  const unauthorized = [];
  await page.route('**/api/v1/admin/school-options?**', route =>
    route.fulfill({ status: 403, json: { code: 'forbidden' } }),
  );
  await page.route('**/api/v1/catalog/admin/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/objects')) unauthorized.push(url.href);
    return route.fulfill({ status: 403, json: { code: 'forbidden' } });
  });
  const locale = info.project.metadata.locale;
  await page.goto(`${base}/catalog/timetable?lang=${locale}`);
  await expect(page.getByRole('alert')).toContainText(copy(locale).errors.forbidden);
  expect(unauthorized).toEqual([]);
});
