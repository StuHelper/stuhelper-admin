import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:18786';

test('saves information query runtime settings with the current revision and no reason', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const l = JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8')).informationQuerySettings;
  await schoolSession(page);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities: ['information-query.settings.manage'] } }));
  let settings = { revision: '7', bot_enabled: false, bot_configured: true, retention_months: 12, prune_paused: false, authorized_groups: [] };
  const written = [];
  await page.route('**/api/v1/information-query/admin/settings', async route => {
    const request = route.request();
    if (request.method() === 'PUT') {
      const { expected_revision, ...body } = request.postDataJSON();
      expect(expected_revision).toBe(settings.revision);
      expect(request.headers()['idempotency-key']).toBeTruthy();
      written.push(body);
      settings = { ...settings, ...body, revision: '8' };
    }
    await route.fulfill({ json: settings });
  });
  await page.goto(`${base}/system/information-query-settings?lang=${locale}`);
  await page.getByLabel(l.bot, { exact: true }).check();
  await page.getByRole('button', { name: l.addGroup, exact: true }).click();
  const mode = page.getByLabel(l.authorizationMode, { exact: true });
  await expect(mode).toHaveValue('individual');
  await mode.selectOption('group');
  await expect(page.getByText(l.groupModeWarning)).toBeVisible();
  await page.getByLabel(l.groupId, { exact: true }).fill('dev_group_openid');
  await expect(page.locator('button[type=submit]')).toBeDisabled();
  const school = page.getByLabel(l.groupSchool, { exact: true });
  await expect(school).toHaveValue('');
  await school.selectOption('school');
  await page.getByLabel(l.groupLabel, { exact: true }).fill('StuHelper Dev');
  const retention = page.getByLabel(l.retention, { exact: true });
  await retention.fill('24');
  await page.getByLabel(l.pause, { exact: true }).check();
  await page.locator('button[type=submit]').click();
  await expect(page.locator('button[type=submit]')).toBeDisabled();
  expect(written).toEqual([{
    bot_enabled: true,
    retention_months: 24,
    prune_paused: true,
    authorized_groups: [{ authorization_mode: 'group', platform: 'official', group_id: 'DEV_GROUP_OPENID', school: 'school', label: 'StuHelper Dev' }],
  }]);
});
