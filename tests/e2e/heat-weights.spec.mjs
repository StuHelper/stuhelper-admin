import fs from 'node:fs';
import path from 'node:path';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_HEAT_TEST_ORIGIN ?? 'http://127.0.0.1:18786';
const endpoint = /\/api\/v1\/reviews\/admin\/heat-weights(?:\?.*)?$/;

async function heatAccess(page, locale) {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?**', route =>
    route.fulfill({ status: 403, json: { code: 'permission_denied' } }));
  await page.route('**/api/v1/session/admin/navigation', route =>
    route.fulfill({ json: { all: false, paths: ['/system/operations', '/system/heat-weights'] } }));
  await page.route('**/api/v1/system/capabilities', route =>
    route.fulfill({ json: { api_version: 1, capabilities: ['reviews.heat-weights'] } }));
  return JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8')).heatWeights;
}

async function openHeatPage(page, locale, title) {
  await page.goto(`${base}/system/operations?lang=${locale}`);
  await page.getByRole('link', { name: title }).click();
  await expect(page).toHaveURL(/\/system\/heat-weights/);
}

test('loads and saves published heat weights with scope, validation, and revision checks', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const messages = await heatAccess(page, locale);
  let current = { revision: 0, weights: { view_weight: 2, favorite_weight: 3, review_weight: 5, interaction_weight: 7 } };
  let denied = false;
  const requests = [];
  await page.route(endpoint, route => {
    if (denied) return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
    if (route.request().method() === 'GET') return route.fulfill({ json: current });
    const body = route.request().postDataJSON();
    requests.push({ body, key: route.request().headers()['idempotency-key'] });
    if (body.revision !== current.revision) return route.fulfill({ status: 409, json: { code: 'revision_conflict' } });
    current = { ...body, revision: current.revision + 1 };
    return route.fulfill({ json: current });
  });
  await openHeatPage(page, locale, messages.title);
  await expect(page.getByRole('heading', { name: messages.title }).last()).toBeVisible();
  const views = page.locator('#heat-view_weight');
  const favorites = page.locator('#heat-favorite_weight');
  const reviews = page.locator('#heat-review_weight');
  const interactions = page.locator('#heat-interaction_weight');
  const save = page.locator('form button[type="submit"]');
  await expect(views).toHaveAttribute('aria-valuenow', '2');
  await expect(interactions).toHaveAttribute('aria-valuenow', '7');
  expect(await views.evaluate(input => input.clientWidth)).toBeGreaterThan(150);
  if (locale === 'ar-EG') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const screenshots = process.env.STUHELPER_HEAT_SCREENSHOTS;
  if (screenshots && ['ar-EG', 'zh-CN'].includes(locale)) {
    await page.screenshot({ animations: 'disabled', path: path.join(screenshots, `${info.project.name}.png`) });
  }

  await views.fill('1000001');
  await views.blur();
  expect(Number(await views.inputValue())).toBe(1000001);
  await expect(save).toBeDisabled();
  await views.fill('2');
  await views.blur();
  for (const field of [views, favorites, reviews]) {
    await field.fill('0');
    await field.blur();
  }
  await expect(save).toBeDisabled();
  await expect(page.getByRole('status').filter({ hasText: messages.invalid })).toBeVisible();
  await favorites.fill('3.5');
  await favorites.blur();
  await save.click();
  await expect.poll(() => requests.at(-1)).toEqual({
    body: { revision: 0, weights: { view_weight: 0, favorite_weight: 3.5, review_weight: 0, interaction_weight: 7 } },
    key: expect.any(String),
  });
  await expect(save).toBeDisabled();

  current = { revision: 2, weights: { ...current.weights, favorite_weight: 4 } };
  await interactions.fill('5');
  await interactions.blur();
  await save.click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.getByRole('button', { name: messages.reload }).click();
  await expect(favorites).toHaveAttribute('aria-valuenow', '4');
  await interactions.fill('5');
  await interactions.blur();
  denied = true;
  await save.click();
  await expect(favorites).toHaveCount(0);
});

test('shortens the displayed window and restores it only with verified coverage', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const messages = await heatAccess(page, locale);
  const weights = { view_weight: 2, favorite_weight: 3, review_weight: 5, interaction_weight: 7 };
  let revision = 0;
  let days = 30;
  let verified;
  let denied = false;
  const writes = [];
  await page.route(endpoint, route => {
    const request = route.request();
    if (denied) return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
    if (request.method() === 'GET') {
      const baseSettings = { revision, weights };
      if (new URL(request.url()).searchParams.get('include_window') !== 'true') return route.fulfill({ json: baseSettings });
      return route.fulfill({ json: { ...baseSettings, window_days: days, verified_window_days: verified } });
    }
    const body = request.postDataJSON();
    writes.push(body);
    if (body.window_days > Math.max(days, verified ?? 0)) {
      return route.fulfill({ status: 409, json: { code: 'conflict', subcode: 'heat_window_uncovered', field: 'window_days' } });
    }
    days = body.window_days;
    revision += 1;
    return route.fulfill({ json: { ...body, revision } });
  });

  await openHeatPage(page, locale, messages.title);
  const field = page.locator('#heat-window-days');
  const save = page.locator('form button[type="submit"]');
  await expect(field).toHaveAttribute('aria-valuenow', '30');
  await expect(field).toHaveAttribute('aria-valuemax', '30');
  if (locale === 'ar-EG') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const screenshots = process.env.STUHELPER_HEAT_WINDOW_SCREENSHOTS;
  if (screenshots && ['ar-EG', 'zh-CN'].includes(locale)) {
    await page.screenshot({ animations: 'disabled', path: path.join(screenshots, `${info.project.name}.png`) });
  }
  await field.fill('31');
  await field.blur();
  await expect(field).toHaveValue('31');
  await expect(save).toBeDisabled();
  await field.fill('30');
  await field.blur();
  await field.fill('7');
  await field.blur();
  await save.click();
  await expect.poll(() => writes.at(-1)).toEqual({ revision: 0, weights, window_days: 7 });
  await expect(field).toHaveAttribute('aria-valuemax', '7');
  await expect(save).toBeDisabled();

  verified = 30;
  await openHeatPage(page, locale, messages.title);
  await expect(field).toHaveAttribute('aria-valuemax', '30');
  await field.fill('30');
  await field.blur();
  verified = undefined;
  await save.click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.getByRole('button', { name: messages.reload }).click();
  await expect(field).toHaveAttribute('aria-valuenow', '7');
  await expect(field).toHaveAttribute('aria-valuemax', '7');

  verified = 30;
  await openHeatPage(page, locale, messages.title);
  await expect(field).toHaveAttribute('aria-valuemax', '30');
  await field.fill('30');
  await field.blur();
  await save.click();
  await expect.poll(() => writes.at(-1)).toEqual({ revision: 1, weights, window_days: 30 });
  await expect(save).toBeDisabled();

  await field.fill('20');
  await field.blur();
  denied = true;
  await save.click();
  await expect(field).toHaveCount(0);
});
