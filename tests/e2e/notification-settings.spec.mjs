import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const origin =
  process.env.STUHELPER_NOTIFICATION_SETTINGS_TEST_ORIGIN ??
  'http://127.0.0.1:18786';
const settingsURL = '**/api/v1/notifications/admin/settings';
const defaults = {
  revision: 1,
  read_retention_seconds: 15_552_000,
  unread_retention_seconds: 31_536_000,
  aggregation_seconds: 300,
};

test.beforeEach(async ({ page }) => {
  await schoolSession(page);
  await page.route(/\/api\/v1\/admin\/legal\/documents(?:\?|$)/u, (route) =>
    route.fulfill({ status: 403, json: { code: 'forbidden' } }),
  );
  await page.route('**/api/v1/system/capabilities', (route) =>
    route.fulfill({
      json: { api_version: 1, capabilities: ['notifications.configure'] },
    }),
  );
});

function labels(info) {
  const files = `apps/web-antd/src/locales/langs/${info.project.metadata.locale}`;
  const read = (name) => JSON.parse(readFileSync(join(files, name), 'utf8'));
  return { ...read('page.json'), settings: read('notificationSettings.json') };
}

async function open(page, info) {
  await page.goto(
    `${origin}/system/notification-settings?lang=${info.project.metadata.locale}`,
  );
}

test('loads and saves notification settings without an operator reason', async ({
  page,
}, info) => {
  const { common, settings } = labels(info);
  const saved = [];
  await page.route(settingsURL, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: defaults });
    saved.push(request.postDataJSON());
    expect(request.headers()['idempotency-key']).toMatch(
      /^[A-Za-z0-9_-]{16,128}$/u,
    );
    return route.fulfill({ json: { ...saved.at(-1), revision: 2 } });
  });
  await open(page, info);
  await expect(
    page.getByRole('heading', { name: settings.title }),
  ).toBeVisible();
  const read = page.locator('#read_retention_seconds');
  await expect(read).toHaveValue('180');
  await expect(page.locator('#unread_retention_seconds')).toHaveValue('365');
  await expect(page.locator('#aggregation_seconds')).toHaveValue('5');
  await expect(page.locator('textarea')).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr',
  );

  await read.fill('179');
  await read.press('Tab');
  await expect(page.getByText(settings.retentionWarning)).toBeVisible();
  const unit = page.locator('#aggregation_seconds-unit');
  await unit.press('ArrowDown');
  await page
    .locator('.ant-select-dropdown:visible')
    .getByText(settings.seconds, { exact: true })
    .click();
  const save = page.getByRole('button', { name: common.save, exact: true });
  await save.click();
  await expect(page.getByText(settings.saved)).toBeVisible();
  await expect(save).toBeDisabled();
  expect(saved).toEqual([
    { ...defaults, read_retention_seconds: 15_465_600, aggregation_seconds: 5 },
  ]);

  const pageWidth = await page.evaluate(() => ({
    content: document.documentElement.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  expect(pageWidth.content).toBeLessThanOrEqual(pageWidth.viewport);
  const output = process.env.STUHELPER_NOTIFICATION_SETTINGS_SCREENSHOTS;
  if (output && ['ar-EG', 'zh-CN'].includes(info.project.metadata.locale)) {
    await page.screenshot({
      path: join(output, `notifications-${info.project.name}.png`),
      fullPage: true,
    });
  }
});

test('reloads after a revision conflict and clears the form when access is lost', async ({
  page,
}, info) => {
  const { common, errors, settings } = labels(info);
  let reading = defaults;
  let allowed = true;
  await page.route(settingsURL, (route) => {
    if (!allowed)
      return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    if (route.request().method() === 'GET')
      return route.fulfill({ json: reading });
    reading = { ...defaults, revision: 2, aggregation_seconds: 600 };
    return route.fulfill({
      status: 409,
      json: { code: 'settings_revision_conflict' },
    });
  });
  await open(page, info);
  const aggregation = page.locator('#aggregation_seconds');
  await expect(aggregation).toHaveValue('5');
  await aggregation.fill('6');
  await aggregation.press('Tab');
  await page.getByRole('button', { name: common.save, exact: true }).click();
  await expect(page.getByText(settings.conflict)).toBeVisible();
  await page.getByRole('button', { name: common.retry, exact: true }).click();
  await expect(aggregation).toHaveValue('10');
  await aggregation.fill('11');
  await aggregation.press('Tab');
  allowed = false;
  await page.getByRole('button', { name: common.save, exact: true }).click();
  await expect(page.getByText(errors.forbidden)).toBeVisible();
  await expect(aggregation).toHaveCount(0);
});
