import { readFileSync } from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

test('teacher homepage schedule publishes scoped revisions and hides controls on revocation', async ({ page }, info) => {
  await schoolSession(page);
  const locale = info.project.metadata.locale;
  const directory = `apps/web-antd/src/locales/langs/${locale}`;
  const labels = JSON.parse(readFileSync(`${directory}/teacherRefreshSchedule.json`, 'utf8'));
  const { common } = JSON.parse(readFileSync(`${directory}/page.json`, 'utf8'));
  const scheduled = { revision: 0, time_zone: 'Asia/Shanghai', updated_at: null, policy: { enabled: false, days: [1], start_minute: 690, window_minutes: 15 } };
  const writes = [];
  let allowed = true;
  await page.route('**/api/v1/catalog/admin/schools/school/teacher-sites/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/refresh')) return route.fulfill({ json: { latest: null, counts: { teaching: 0, official: 0, both: 0, eligible: 0 } } });
    if (path.endsWith('/unmatched')) return route.fulfill({ json: { items: [], total: 0, reason_counts: {}, next: '', revision: 0, observed_at: null } });
    if (!path.endsWith('/refresh-schedule')) return route.fallback();
    if (!allowed) return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    if (request.method() === 'PUT') {
      const body = request.postDataJSON();
      writes.push({ body, key: request.headers()['idempotency-key'] });
      if (body.expected_revision !== scheduled.revision) return route.fulfill({ status: 409, json: { code: 'conflict' } });
      Object.assign(scheduled, { revision: scheduled.revision + 1, updated_at: '2026-12-05T04:00:00Z', policy: body.policy });
    }
    return route.fulfill({ json: scheduled });
  });
  const port = process.env.STUHELPER_PREVIEW_PORT || '18786';
  await page.goto(`http://127.0.0.1:${port}/catalog/teacher-sites?lang=${locale}`);
  const editor = page.getByRole('region', { name: labels.title, exact: true });
  const toggle = editor.getByRole('checkbox', { name: labels.enabled, exact: true });
  const save = editor.getByRole('button', { name: common.save, exact: true });
  await expect(editor.getByText(labels.paused, { exact: true })).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect(save).toBeDisabled();
  await toggle.check();
  await editor.getByLabel(labels.start, { exact: true }).fill('11:35');
  await save.click();
  await expect(editor.getByText(labels.active, { exact: true })).toBeVisible();
  expect(writes).toEqual([{ key: expect.any(String), body: { expected_revision: 0, policy: { enabled: true, days: [1], start_minute: 695, window_minutes: 15 } } }]);
  if (locale === 'ar-EG') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await info.attach('teacher-refresh-schedule', { body: await page.screenshot(), contentType: 'image/png' });

  scheduled.revision += 1;
  scheduled.policy.start_minute = 710;
  await toggle.uncheck();
  await save.click();
  const reload = editor.getByRole('button', { name: labels.reload, exact: true });
  await expect(reload).toHaveCount(1);
  page.once('dialog', (dialog) => dialog.accept());
  await reload.click();
  await expect(toggle).toBeChecked();
  await expect(editor.getByLabel(labels.start, { exact: true })).toHaveValue('11:50');

  allowed = false;
  await toggle.uncheck();
  await save.click();
  await expect(editor).toHaveCount(0);
});
