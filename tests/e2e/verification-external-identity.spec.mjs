import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? '18786'}`;
const csrf = 'a'.repeat(43);
const marketPath = '**/api/v1/admin/verification/market-policy';
const faceIDPath = '**/api/v1/admin/verification/schools/school/faceid-policy';
const missing = { status: 404, json: { code: 'not_found' } };
const forbidden = { status: 403, json: { code: 'forbidden' } };
const school = {
  id: 'school', name: 'Demo University', enabled: true, methods: ['manual_material_review'],
  notice_version: 'v1', opening_date: '2026-09-01', newcomer_days: 90, email_domain: '',
  material_types: ['student_card'], revision: 1,
};
const ceiling = { attempts_per_hour: 6, attempts_per_day: 18 };
const initialFaceID = { revision: 1, limits: { ...ceiling }, deployment_ceiling: ceiling };
const initialMarket = { revision: 1, paused: false, available: true };

function localeText(locale, file) {
  return JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8'))[file];
}

async function verificationSettings(page, locale, global = false, schools = [school]) {
  await page.context().addCookies([{ name: 'stuhelper_csrf', url: base, value: csrf }]);
  await schoolSession(page, 'school', global);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: ['verification.admin'] } }));
  await page.route('**/api/v1/session/admin/navigation', route => route.fulfill({ json: { all: global, paths: ['/verification'] } }));
  await page.route('**/api/v1/catalog/admin/schools/school/teacher-sites/**', route => route.fulfill(forbidden));
  await page.route('**/api/v1/admin/legal/documents?**', route => route.fulfill(forbidden));
  await page.route('**/api/v1/admin/verification/access', route => route.fulfill({ json: { allowed: true } }));
  await page.route('**/api/v1/admin/verification/attempt-policy', route => route.fulfill(forbidden));
  await page.route('**/api/v1/verification/schools?**', route => route.fulfill({ json: schools }));
  await page.route('**/api/v1/admin/verification/schools/school/applications?**', route => route.fulfill({ json: [] }));
  await page.route('**/api/v1/admin/verification/schools/school', route => route.fulfill({ json: school }));
  const pageText = localeText(locale, 'page');
  const labels = localeText(locale, 'verificationExternalIdentity');
  await page.goto(`${base}/verification?lang=${locale}`);
  await expect(page.getByText(pageText.verification.noApplications, { exact: true })).toBeVisible();
  const tab = page.getByRole('tab', { name: pageText.verification.tabs.configuration, exact: true });
  await expect(tab).toHaveAttribute('aria-disabled', 'false');
  await tab.press('Enter');
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return { pageText, labels };
}

function record(request) {
  expect(request.method()).toBe('PUT');
  expect(request.headers()['x-csrf-token']).toBe(csrf);
  const key = request.headers()['idempotency-key'];
  expect(key).toBeTruthy();
  return { key, body: request.postDataJSON() };
}

test('market identity policy pauses and resumes using the original receipt after a lost response', async ({ page }, info) => {
  const writes = [];
  const paused = { revision: 2, paused: true, available: false };
  const latest = { ...paused, revision: 3 };
  await page.route(faceIDPath, route => route.fulfill(missing));
  await page.route(marketPath, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: writes.length > 0 ? latest : initialMarket });
    writes.push(record(route.request()));
    if (writes.length === 1) return route.abort('failed');
    if (writes.length === 2) return route.fulfill({ json: paused });
    return route.fulfill({ json: { revision: 4, paused: false, available: true } });
  });
  const locale = info.project.metadata.locale;
  const { pageText, labels } = await verificationSettings(page, locale, true);
  const market = page.getByRole('region', { name: labels.market, exact: true });
  const pause = market.getByRole('switch', { name: labels.pause, exact: true });
  const save = market.getByRole('button', { name: pageText.common.save, exact: true });
  await expect(market.getByText(labels.accepting, { exact: true })).toBeVisible();
  await expect(save).toBeDisabled();
  if (['desktop-zh-CN', 'mobile-ar-EG'].includes(info.project.name)) {
    await market.screenshot({ path: info.outputPath('market-policy.png'), animations: 'disabled' });
  }
  await pause.click();
  await save.click();
  await expect(pause).toBeDisabled();
  await market.getByRole('button', { name: pageText.common.retryOriginal, exact: true }).click();
  await expect(market.getByRole('status')).toContainText(pageText.common.saved);
  await expect(pause).toBeEnabled();
  await expect(market.getByText(labels.paused, { exact: true })).toBeVisible();
  await pause.click();
  await save.click();
  await expect(market.getByText(labels.accepting, { exact: true })).toBeVisible();
  expect(writes.map(write => write.body)).toEqual([{ revision: 1, paused: true }, { revision: 1, paused: true }, { revision: 3, paused: false }]);
  expect(writes[1].key).toBe(writes[0].key);
  expect(writes[2].key).not.toBe(writes[1].key);
  await expect(page.getByRole('region', { name: labels.faceID, exact: true })).toHaveCount(0);
});

test('school FaceID policy displays the deployment ceiling and resolves a revision conflict', async ({ page }, info) => {
  let current = initialFaceID;
  const writes = [];
  await page.route(marketPath, route => route.fulfill(forbidden));
  await page.route(faceIDPath, async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: current });
    const write = record(route.request());
    writes.push(write);
    if (writes.length === 1) {
      current = { ...initialFaceID, revision: 2, limits: { ...ceiling, attempts_per_day: 12 } };
      return route.fulfill({ status: 409, json: { code: 'conflict' } });
    }
    current = { ...current, revision: 3, limits: write.body.limits };
    return route.fulfill({ json: current });
  });
  const locale = info.project.metadata.locale;
  const { pageText, labels } = await verificationSettings(page, locale);
  const faceID = page.getByRole('region', { name: labels.faceID, exact: true });
  const hourly = faceID.getByLabel(labels.attempts_per_hour, { exact: true });
  const daily = faceID.getByLabel(labels.attempts_per_day, { exact: true });
  const save = faceID.getByRole('button', { name: pageText.common.save, exact: true });
  await expect(hourly).toHaveValue('6');
  const limit = localeText(locale, 'verificationAttemptPolicy').deploymentCeiling.replace('{limit}', new Intl.NumberFormat(locale).format(6));
  await expect(faceID.getByText(limit, { exact: true })).toBeVisible();
  await hourly.fill('7');
  await expect(save).toBeDisabled();
  await hourly.fill('4');
  await save.click();
  await expect(save).toBeDisabled();
  await faceID.getByRole('button', { name: pageText.common.reloadCompare, exact: true }).click();
  await expect(faceID.getByText(pageText.common.compareNotice, { exact: true })).toBeVisible();
  await expect(hourly).toHaveValue('4');
  await expect(daily).toHaveValue('12');
  await save.click();
  await expect(faceID.getByRole('status')).toContainText(pageText.common.saved);
  expect(writes.map(write => write.body)).toEqual([
    { revision: 1, limits: { attempts_per_hour: 4, attempts_per_day: 18 } },
    { revision: 2, limits: { attempts_per_hour: 4, attempts_per_day: 12 } },
  ]);
  expect(writes[1].key).not.toBe(writes[0].key);
  await expect(page.getByRole('region', { name: labels.market, exact: true })).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
  await expect.poll(() => faceID.evaluate(el => {
    const { left, right } = el.getBoundingClientRect();
    return left >= -1 && right <= innerWidth + 1 && el.scrollWidth <= el.clientWidth + 1;
  })).toBe(true);
  if (['desktop-zh-CN', 'mobile-ar-EG'].includes(info.project.name)) {
    await faceID.screenshot({ path: info.outputPath('faceid-policy.png'), animations: 'disabled' });
  }
});

test('switching schools confirms an unsaved FaceID draft before discarding it', async ({ page }, info) => {
  const second = { ...school, id: 'school-two', name: 'Second University' };
  const secondPolicy = { ...initialFaceID, limits: { ...ceiling, attempts_per_hour: 3 } };
  const prompts = [];
  let secondReads = 0;
  await page.route(marketPath, route => route.fulfill(forbidden));
  await page.route(faceIDPath, route => route.fulfill({ json: initialFaceID }));
  await page.route('**/api/v1/admin/verification/schools/school-two/faceid-policy', route => {
    secondReads++;
    return route.fulfill({ json: secondPolicy });
  });
  await page.route('**/api/v1/admin/verification/schools/school-two', route => route.fulfill({ json: second }));
  await page.route('**/api/v1/admin/verification/schools/school-two/applications?**', route => route.fulfill({ json: [] }));
  const { pageText, labels } = await verificationSettings(page, info.project.metadata.locale, true, [school, second]);
  const faceID = page.getByRole('region', { name: labels.faceID, exact: true });
  const hourly = faceID.getByLabel(labels.attempts_per_hour, { exact: true });
  await expect(hourly).toHaveValue('6');
  await hourly.fill('4');

  const picker = page.locator('.ant-form-item').filter({ has: page.locator('#verification-school') }).locator('.ant-select-selector');
  const option = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByTitle(second.name, { exact: true });
  page.once('dialog', async dialog => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await picker.click();
  await option.click();
  await expect(hourly).toHaveValue('4');
  expect(secondReads).toBe(0);
  expect(prompts).toEqual([pageText.common.leaveUnsaved]);

  page.once('dialog', async dialog => {
    prompts.push(dialog.message());
    await dialog.accept();
  });
  await picker.click();
  await option.click();
  await expect(hourly).toHaveValue('3');
  expect(secondReads).toBe(1);
  expect(prompts).toEqual([pageText.common.leaveUnsaved, pageText.common.leaveUnsaved]);
});

test('school FaceID policy clears on revocation and leaves the school settings accessible', async ({ page }, info) => {
  await page.route(marketPath, route => route.fulfill(missing));
  await page.route(faceIDPath, route => route.request().method() === 'GET'
    ? route.fulfill({ json: initialFaceID })
    : route.fulfill(forbidden));
  const { pageText, labels } = await verificationSettings(page, info.project.metadata.locale);
  const faceID = page.getByRole('region', { name: labels.faceID, exact: true });
  await faceID.getByLabel(labels.attempts_per_hour, { exact: true }).fill('3');
  await faceID.getByRole('button', { name: pageText.common.save, exact: true }).click();
  await expect(faceID).toHaveCount(0);
  await expect(page.getByLabel(pageText.verification.schoolName, { exact: true })).toHaveValue(school.name);
});

test('school day limits keep the exact draft after blur and block invalid changes', async ({ page }, info) => {
  await page.route(marketPath, route => route.fulfill(forbidden));
  await page.route(faceIDPath, route => route.fulfill(missing));
  await verificationSettings(page, info.project.metadata.locale);
  const days = page.locator('#verificationview-field-9');
  const save = days.locator('xpath=ancestor::form').locator('button[type=submit]').last();
  await expect(days).toHaveValue('90');
  for (const value of ['367', '-1', '1.5', '']) {
    await days.fill(value);
    await days.blur();
    await expect(days).toHaveValue(value);
    await expect(save).toBeDisabled();
  }
  await days.fill('366');
  await days.blur();
  await expect(save).toBeEnabled();
});
