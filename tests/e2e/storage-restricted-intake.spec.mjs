import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const origin = process.env.STUHELPER_RESTRICTED_INTAKE_TEST_ORIGIN ?? 'http://127.0.0.1:18786';
const api = '**/api/v1/storage/restricted-intake-policy';
const openState = { revision: 1, paused: false, deployment_enabled: true, control_ready: true, can_manage: true };

function labels(info) {
  const dir = `apps/web-antd/src/locales/langs/${info.project.metadata.locale}`;
  const read = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
  return { ...read('page'), intake: read('restrictedIntake') };
}

async function open(page, info) {
  await schoolSession(page);
  await page.route(/\/api\/v1\/admin\/legal\/documents(?:\?|$)/u, (route) => route.fulfill({ status: 403, json: { code: 'forbidden' } }));
  await page.route('**/api/v1/system/capabilities', (route) => route.fulfill({ json: { api_version: 1, capabilities: ['storage.admissions'] } }));
  await page.goto(`${origin}/storage/restricted-intake?lang=${info.project.metadata.locale}`);
}

test('requires the deployed guard and retries the same authorized pause', async ({ page }, info) => {
  const { common, intake } = labels(info);
  let policy = { ...openState, control_ready: false };
  const writes = [];
  await page.route(api, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: policy });
    const body = request.postDataJSON();
    writes.push({ body, key: request.headers()['idempotency-key'] });
    policy = { ...policy, paused: true, revision: 2 };
    if (writes.length === 1) return route.abort('failed');
    return route.fulfill({ json: { paused: policy.paused, revision: policy.revision } });
  });
  await open(page, info);
  await expect(page.getByRole('heading', { name: intake.title, exact: true })).toBeVisible();
  await expect(page.getByText(intake.active, { exact: true })).toBeVisible();
  await expect(page.getByText(intake.controlUnavailable, { exact: true })).toBeVisible();
  const pause = page.getByRole('button', { name: intake.pause, exact: true });
  await expect(pause).toBeDisabled();
  policy = { ...openState };
  await page.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(pause).toBeEnabled();
  await pause.click();
  await page.getByRole('button', { name: common.retryOriginal, exact: true }).click();
  await expect(page.getByText(intake.paused, { exact: true })).toBeVisible();
  expect(writes).toEqual([{ body: { revision: 1, paused: true }, key: expect.any(String) }, writes[0]]);
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const screenshots = process.env.STUHELPER_RESTRICTED_INTAKE_SCREENSHOTS;
  if (screenshots && ['ar-EG', 'zh-CN'].includes(info.project.metadata.locale)) {
    await page.screenshot({ path: join(screenshots, `${info.project.name}.png`), fullPage: true });
  }
});

test('distinguishes deployment closure and removes actions when management is revoked', async ({ page }, info) => {
  const { common, intake } = labels(info);
  let policy = { ...openState, paused: true, deployment_enabled: false };
  let puts = 0;
  await page.route(api, (route) => {
    if (route.request().method() === 'PUT') puts++;
    return route.fulfill({ json: policy });
  });
  await open(page, info);
  await expect(page.getByText(intake.deploymentDisabled, { exact: true })).toBeVisible();
  const resume = page.getByRole('button', { name: intake.resume, exact: true });
  await expect(resume).toBeDisabled();
  policy = { ...policy, deployment_enabled: true, can_manage: false };
  await page.getByRole('button', { name: common.refresh, exact: true }).click();
  await expect(page.getByText(intake.paused, { exact: true })).toBeVisible();
  await expect(page.getByText(intake.readOnly, { exact: true })).toBeVisible();
  await expect(resume).toHaveCount(0);
  expect(puts).toBe(0);
});
