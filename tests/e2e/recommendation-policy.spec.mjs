import fs from 'node:fs';
import path from 'node:path';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_RECOMMENDATION_TEST_ORIGIN ?? 'http://127.0.0.1:18786';

test('operates site-wide thresholds from server defaults and checks revision conflicts', async ({ page }, info) => {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?**', route =>
    route.fulfill({ status: 403, json: { code: 'permission_denied' } }));
  await page.route('**/api/v1/session/admin/navigation', route =>
    route.fulfill({ json: { all: false, paths: ['/system/operations', '/system/recommendation-settings'] } }));
  await page.route('**/api/v1/system/capabilities', route =>
    route.fulfill({ json: { api_version: 1, capabilities: ['reviews.moderate'] } }));
  const locale = info.project.metadata.locale;
  const messages = JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8')).recommendationSettings;
  let current = { revision: 0, minimum_samples: 3, average_at: 2.5, recommended_at: 3.5, strongly_recommended_at: 4.5 };
  let denied = false;
  const requests = [];
  await page.route('**/api/v1/reviews/admin/recommendation-policy', route => {
    if (denied) return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
    if (route.request().method() === 'GET') return route.fulfill({ json: current });
    const body = route.request().postDataJSON();
    requests.push(body);
    if (body.revision !== current.revision) return route.fulfill({ status: 409, json: { code: 'revision_conflict' } });
    current = { ...body, revision: current.revision + 1 };
    return route.fulfill({ json: current });
  });
  await page.goto(`${base}/system/operations?lang=${locale}`);
  await page.getByRole('link', { name: messages.title }).click();
  await expect(page).toHaveURL(/\/system\/recommendation-settings/);
  await expect(page.getByRole('heading', { name: messages.title }).last()).toBeVisible();
  const sample = page.locator('#recommendation-minimum_samples');
  const strong = page.locator('#recommendation-strongly_recommended_at');
  await expect(sample).toHaveValue('3');
  await expect(page.locator('input[required]')).toHaveCount(0);
  expect(await sample.evaluate(input => input.getBoundingClientRect().width)).toBeGreaterThan(80);
  if (locale === 'ar-EG') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const screenshots = process.env.STUHELPER_RECOMMENDATION_SCREENSHOTS;
  if (screenshots && ['ar-EG', 'zh-CN'].includes(locale)) {
    await page.screenshot({ animations: 'disabled', path: path.join(screenshots, `${info.project.name}.png`) });
  }
  const save = page.locator('form button[type="submit"]');
  await sample.fill('1001');
  await sample.blur();
  await expect(sample).toHaveValue('1001');
  await expect(save).toBeDisabled();
  await sample.fill('3');
  await sample.blur();
  await strong.fill('3');
  await strong.blur();
  await expect(save).toBeDisabled();
  await expect(page.getByRole('status').filter({ hasText: messages.order })).toBeVisible();
  await strong.fill('5');
  await strong.blur();
  await sample.fill('7');
  await sample.blur();
  await save.click();
  await expect.poll(() => requests.at(-1)).toEqual({
    revision: 0, minimum_samples: 7, average_at: 2.5, recommended_at: 3.5, strongly_recommended_at: 5,
  });
  await expect(save).toBeDisabled();
  current = { ...current, revision: 2, minimum_samples: 8 };
  await sample.fill('6');
  await sample.blur();
  await save.click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await page.getByRole('button', { name: messages.reload }).click();
  await expect(sample).toHaveValue('8');
  await sample.fill('9');
  await sample.blur();
  denied = true;
  await save.click();
  await expect(sample).toHaveCount(0);
});
