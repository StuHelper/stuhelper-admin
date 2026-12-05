import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) => JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${info.project.metadata.locale}/page.json`, 'utf8'));
const base = 'http://127.0.0.1:18786';
function watch(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (/\[intlify\].*(Not found|Fall back)/i.test(message.text())) errors.push(message.text()); });
  return errors;
}
async function fits(page, info) {
  await expect(page.locator('html')).toHaveAttribute('dir', info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('custody administration resumes original consent without credential access', async ({ page }, info) => {
  const all = catalogue(info); const m = all.custody; const c = all.common; const errors = watch(page); const posts = [];
  const item = { id: '00000000-0000-4000-8000-000000000001', adapter: 'bhpan', revision: 2, state: 'blocked', authorization_expires_at: '2030-01-01T00:00:00Z', request_id: '00000000-0000-4000-8000-000000000002', last_error: 'result_unknown' };
  let reject = false;
  await page.route('**/api/v1/storage/custody**', async (route) => {
    if (reject) return route.fulfill({ status: 403, json: { code: 'denied' } });
    const request = route.request();
    if (request.method() === 'POST') {
      posts.push(request.postDataJSON());
      if (posts.length === 1) return route.abort();
      item.state = 'ready';
      item.last_error = '';
      return route.fulfill({ status: 202, json: item });
    }
    return route.fulfill({ json: { items: [item], next_cursor: '' } });
  });
  await page.goto(`${base}/storage/custody?lang=${info.project.metadata.locale}`);
  await expect(page.getByText(m.reasons.result_unknown, { exact: true })).toBeVisible();
  await expect(page.locator('input[type=password]')).toHaveCount(0);
  await fits(page, info);
  await page.getByRole('button', { name: m.resume, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toContainText(m.uncertain);
  await page.getByRole('button', { name: m.retryRecovery, exact: true }).click();
  await expect(page.getByText(m.states.ready, { exact: true })).toBeVisible();
  expect(posts).toHaveLength(2);
  expect(posts[1]).toEqual(posts[0]);
  expect(posts[0]).toEqual({ request_id: item.request_id, revision: 2 });
  reject = true;
  await page.getByRole('button', { name: c.refresh, exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(all.errors.forbidden);
  await expect(page.getByText(m.states.ready, { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('custody administration handles unauthenticated and empty states', async ({ page }, info) => {
  const all = catalogue(info); const c = all.common;
  let allowed = false;
  await page.route('**/api/v1/storage/custody**', (route) => (allowed ? route.fulfill({ json: { items: [], next_cursor: '' } }) : route.fulfill({ status: 401, json: { code: 'authentication_required' } })));
  await page.goto(`${base}/storage/custody?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('alert')).toContainText(all.errors.unauthenticated);
  allowed = true;
  await page.getByRole('button', { name: c.refresh, exact: true }).click();
  await expect(page.getByText(c.empty, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: c.next, exact: true })).toHaveCount(0);
});

test('custody term policy keeps a draft through a conflict and retries the same revision', async ({ page }, info) => {
  await schoolSession(page);
  const messages = catalogue(info);
  const text = messages.custodyTermPolicy;
  const errors = watch(page);
  const day = 86_400;
  const writes = [];
  let allowed = true;
  let policy = { revision: 1, max_term_seconds: day, hard_max_term_seconds: 2 * day };
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['storage.custody.operations', 'storage.custody.operations.policy.manage'] },
  }));
  await page.route('**/api/v1/storage/custody/operations?**', route => route.fulfill({
    json: { items: [], next_cursor: '' },
  }));
  await page.route('**/api/v1/storage/custody/operations/policy', async (route) => {
    if (!allowed) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    const request = route.request();
    if (request.method() === 'PUT') {
      const body = request.postDataJSON();
      writes.push({ body, key: request.headers()['idempotency-key'] });
      if (writes.length === 1) {
        policy = { ...policy, revision: 2, max_term_seconds: day / 2 };
        return route.fulfill({ status: 409, json: { code: 'conflict' } });
      }
      if (writes.length === 2) {
        policy = { ...policy, revision: 3, max_term_seconds: body.max_term_seconds };
        return route.abort('failed');
      }
    }
    return route.fulfill({ json: policy });
  });
  await page.goto(`${base}/storage/custody?lang=${info.project.metadata.locale}`);
  const term = page.getByLabel(text.maximum);
  const save = page.getByRole('button', { name: messages.common.save, exact: true });
  await expect(term).toHaveValue('1');
  await expect(save).toBeDisabled();
  await term.fill('3');
  await expect(save).toBeDisabled();
  await expect(page.getByText(text.invalid, { exact: true })).toBeVisible();
  await term.fill('2');
  await save.click();
  await expect(page.getByText(text.conflict, { exact: true })).toBeVisible();
  await expect(term).toHaveValue('2');
  await expect(page.locator('#custody-term-current')).toContainText(new Intl.NumberFormat(info.project.metadata.locale).format(12));
  await save.click();
  await page.getByRole('button', { name: messages.common.retryOriginal, exact: true }).click();
  await expect(page.getByRole('status')).toContainText(messages.common.saved);
  expect(writes).toHaveLength(3);
  expect(writes[0].body).toEqual({ expected_revision: 1, max_term_seconds: 2 * day });
  expect(writes[1].body).toEqual({ expected_revision: 2, max_term_seconds: 2 * day });
  expect(writes[1].key).not.toBe(writes[0].key);
  expect(writes[2]).toEqual(writes[1]);
  await fits(page, info);
  const screenshots = process.env.STUHELPER_CUSTODY_TERM_SCREENSHOTS;
  if (screenshots) {
    await save.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${screenshots}/custody-term-${info.project.name}.png`, animations: 'disabled' });
  }
  allowed = false;
  await term.fill('1');
  await save.click();
  await expect(term).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a custody policy operator can use the page without custody record access', async ({ page }, info) => {
  await schoolSession(page);
  const messages = catalogue(info);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['storage.custody.operations.policy.manage'] },
  }));
  await page.route('**/api/v1/storage/custody/operations?**', route => route.fulfill({
    status: 403, json: { code: 'forbidden' },
  }));
  await page.route('**/api/v1/storage/custody/operations/policy', route => route.fulfill({
    json: { revision: 1, max_term_seconds: 86_400, hard_max_term_seconds: 172_800 },
  }));
  await page.goto(`${base}/storage/custody?lang=${info.project.metadata.locale}`);
  await expect(page.getByLabel(messages.custodyTermPolicy.maximum)).toHaveValue('1');
  await expect(page.getByText(messages.errors.forbidden, { exact: true })).toHaveCount(0);
  await expect(page.getByRole('table')).toHaveCount(0);
  await expect(page.getByRole('button', { name: messages.common.refresh, exact: true })).toHaveCount(0);
  await fits(page, info);
});
