import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const catalogue = (info) =>
  JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';
const storageExample = JSON.parse(
  fs.readFileSync('tests/fixtures/storage-operations.example.json', 'utf8'),
);

async function fits(page, info) {
  await expect(page.locator('html')).toHaveAttribute(
    'dir',
    info.project.metadata.locale === 'ar-EG' ? 'rtl' : 'ltr',
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test('storage quota accepts binary GB and TB units and submits exact byte counts', async ({
  page,
}, info) => {
  const all = catalogue(info);
  const m = all.storage;
  const writes = [];
  const gbInstance = {
    ...storageExample.instances[0],
    id: 'gb-instance',
    adapter: 'bhpan', account_hint: '1***9', trusted: false,
    limit_bytes: 500 * 2 ** 30,
    used_bytes: 100 * 2 ** 30,
    reserved_bytes: 50 * 2 ** 30,
    available_bytes: 350 * 2 ** 30,
  };
  await page.route('**/api/v1/storage/operations**', async (route) => {
    if (route.request().method() === 'POST') {
      const command = route.request().postDataJSON();
      writes.push(command);
      gbInstance.limit_bytes = command.limit_bytes;
      gbInstance.revision++;
      gbInstance.available_bytes = gbInstance.limit_bytes - gbInstance.used_bytes - gbInstance.reserved_bytes;
      return route.fulfill({ json: gbInstance });
    }
    return route.fulfill({
      json: { ...storageExample, instances: [gbInstance], intake: [{scope:"school",class:"restricted",mode:"paused",contribution_accounts:0,max_file_bytes:0,reason:"storage_restricted_encryption_unavailable"}] },
    });
  });

  await page.goto(`${base}/storage?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('heading', { name: 'BHpan · 1***9' })).toBeVisible();
  await expect(page.getByText(m.trust.storage_restricted_encryption_unavailable, { exact: true })).toBeVisible();
  const quota = page.getByLabel(m.quotaInput);
  await expect(quota).toHaveAttribute('placeholder', '500');
  // 120 GB is below used (100 GB) + reserved (50 GB) = 150 GB.
  await quota.fill('120');
  await expect(
    page.getByRole('button', { name: m.actions.quota, exact: true }),
  ).toBeDisabled();

  // Crossing one TB during refresh must preserve the unit of the active draft.
  const saveLimit = async () => {
    await page.getByRole('button', { name: m.actions.quota, exact: true }).click();
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: all.common.confirm, exact: true }).click();
    await expect(modal).toBeHidden();
  };
  await quota.fill('1024');
  await saveLimit();
  await expect(quota).toHaveAttribute('placeholder', '1024');
  await saveLimit();
  await expect.poll(() => writes.map((write) => write.limit_bytes)).toEqual([
    2 ** 40, 2 ** 40,
  ]);

  // Switch unit to TB and enter 1.5 TB -> 1,649,267,441,664 bytes.
  await page.locator('article .ant-select-selector').click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByTitle(m.quotaUnits.TB, { exact: true })
    .click();
  await quota.fill('1.5');
  await page
    .getByRole('button', { name: m.actions.quota, exact: true })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page
    .getByRole('button', { name: all.common.confirm, exact: true })
    .click();
  await expect.poll(() => writes.length).toBe(3);
  expect(writes[2]).toMatchObject({
    action: 'quota',
    limit_bytes: 1.5 * 2 ** 40,
  });
  await fits(page, info);
});

test('saves the COS warning threshold with the same request on an uncertain result', async ({ page }, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  const messages = all.storage;
  const fallback = {
    ...storageExample.instances[0],
    id: 'cos-fixture',
    adapter: 'cos',
    revision: 3,
    fallback_limit_bytes: 10_000,
    limit_bytes: 9000,
    used_bytes: 5500,
    reserved_bytes: 1800,
    alert_percent: 80,
    capacity_warning: false,
  };
  const written = [];
  const reads = [];
  let includeThreshold = true;
  await page.route('**/api/v1/storage/operations**', async (route) => {
    const request = route.request();
    if (request.method() === 'POST') {
      expect(new URL(request.url()).pathname).toBe('/api/v1/storage/operations/instances/cos-fixture/commands');
      const body = request.postDataJSON();
      written.push({ body, key: request.headers()['idempotency-key'] });
      if (written.length === 1) {
        fallback.alert_percent = body.alert_percent;
        fallback.capacity_warning = true;
        fallback.revision++;
        return route.abort('failed');
      }
      return route.fulfill({ json: fallback });
    }
    reads.push(new URL(request.url()).searchParams.get('include'));
    const legacy = { ...fallback };
    delete legacy.alert_percent;
    delete legacy.fallback_limit_bytes;
    return route.fulfill({ json: { ...storageExample, instances: [includeThreshold ? fallback : legacy] } });
  });
  await page.goto(`${base}/storage?lang=${info.project.metadata.locale}`);
  await expect(page.getByRole('heading', { name: 'COS', exact: true })).toBeVisible();
  const threshold = page.getByLabel(messages.fallbackAlertInput);
  const save = page.getByRole('button', { name: messages.actions.fallback_alert, exact: true });
  await expect(threshold).toHaveValue('80');
  await expect(save).toBeDisabled();
  await threshold.fill('101');
  await expect(save).toBeDisabled();
  await expect(page.getByText(messages.fallbackAlertInvalid, { exact: true })).toBeVisible();
  await threshold.fill('73');
  await save.click();
  const retry = page.getByRole('button', { name: all.common.retryOriginal, exact: true });
  await expect(retry).toBeVisible();
  await retry.click();
  await expect(page.getByRole('status')).toContainText(messages.completed);
  await expect(threshold).toHaveValue('73');
  await expect(save).toBeDisabled();
  expect(written).toHaveLength(2);
  expect(written[0]).toEqual({ key: expect.stringMatching(/^[\da-f-]{36}$/iu), body: { revision: 3, action: 'fallback_alert', alert_percent: 73 } });
  expect(written[0]).toEqual(written[1]);
  expect(new Set(reads)).toEqual(new Set(['fallback_capacity']));
  await fits(page, info);
  const screenshots = process.env.STUHELPER_COS_ALERT_SCREENSHOTS;
  if (screenshots) {
    await save.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${screenshots}/cos-alert-${info.project.name}.png`, animations: 'disabled' });
  }
  includeThreshold = false;
  await page.getByRole('button', { name: all.common.refresh, exact: true }).click();
  await expect(page.getByRole('heading', { name: 'COS', exact: true })).toBeVisible();
  await expect(threshold).toHaveCount(0);
});

test('unmatched teacher homepage jumps to catalog teacher search in page state without URL query params', async ({
  page,
}, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  const catalogQueries = [];
  const scheduleLabels = JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).teacherRefreshSchedule;
  await page.route('**/api/v1/catalog/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/teacher-sites/refresh')) {
      return route.fulfill({
        json: {
          latest: null,
          counts: { teaching: 10, official: 5, both: 4, eligible: 11 },
        },
      });
    }
    if (url.pathname.endsWith('/teacher-sites/refresh-schedule')) {
      return route.fulfill({
        json: {
          revision: 0,
          time_zone: 'Asia/Shanghai',
          updated_at: null,
          policy: { enabled: false, days: [1], start_minute: 690, window_minutes: 15 },
        },
      });
    }
    if (url.pathname.endsWith('/teacher-sites/unmatched')) {
      return route.fulfill({
        json: {
          items: [
            {
              site_id: 'site-1',
              name: 'Zhang Wei',
              unit: 'School of CS',
              reason: 'ambiguous_catalog',
              candidate_count: 2,
            },
          ],
          total: 1,
          reason_counts: { ambiguous_catalog: 1 },
          next: '',
          revision: 1,
          observed_at: '2026-11-15T00:00:00Z',
        },
      });
    }
    const kind = url.searchParams.get('kind');
    if (url.pathname === '/api/v1/catalog/admin/objects') {
      catalogQueries.push(Object.fromEntries(url.searchParams));
      return route.fulfill({
        json: {
          items: [
            {
              id: 'teacher-zw',
              kind: 'teacher',
              school_id: 'school',
              name: 'Zhang Wei',
              credits: null,
              aliases: [],
              revision: 1,
              updated_at: '2026-11-01T00:00:00Z',
            },
          ],
          next: '',
        },
      });
    }
    return route.fulfill({
      json: {
        items:
          kind === 'school'
            ? [
                {
                  id: 'school',
                  kind: 'school',
                  school_id: 'school',
                  name: 'Demo University',
                  credits: null,
                  aliases: [],
                  revision: 1,
                  updated_at: '2026-11-01T00:00:00Z',
                },
              ]
            : [],
        next: '',
      },
    });
  });

  await page.goto(
    `${base}/catalog/teacher-sites?lang=${info.project.metadata.locale}`,
  );
  await expect(page.locator('main nav').getByRole('link', { name: all.teacherHomepage.nav.matching, exact: true }))
    .toHaveAttribute('href', '/catalog/teacher-sites/matching');
  await expect(page.getByText(all.teacherSites.unmatched, { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: scheduleLabels.title, exact: true })).toBeVisible();
  await page
    .getByRole('button', { name: all.teacherSites.checkCatalog, exact: true })
    .click();
  await expect(page).toHaveURL(`${base}/catalog`);
  expect(new URL(page.url()).search).toBe('');
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.locator('#catalogview-field-1')).toHaveValue('Zhang Wei');
  await expect
    .poll(() => catalogQueries.at(-1))
    .toMatchObject({ kind: 'teacher', q: 'Zhang Wei', school_id: 'school' });
  await fits(page, info);
});

test('catalog import preview displays state counts and filters rows by change status in URL query', async ({
  page,
}, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  await page.route('**/api/v1/catalog/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/imports/preview')) {
      return route.fulfill({
        json: {
          valid: true,
          code: 'ok',
          preview_token: 'tok-1',
          changes: [
            { id: 'c-new', kind: 'course', state: 'new', fields: ['name'] },
            {
              id: 'c-conflict',
              kind: 'course',
              state: 'conflict',
              fields: ['credits'],
            },
          ],
        },
      });
    }
    return route.fulfill({
      json: {
        items: [
          {
            id: 'school',
            kind: 'school',
            school_id: 'school',
            name: 'Demo University',
            credits: null,
            aliases: [],
            revision: 1,
            updated_at: '2026-11-01T00:00:00Z',
          },
        ],
        next: '',
      },
    });
  });

  await page.goto(`${base}/catalog/imports?lang=${info.project.metadata.locale}`);
  await expect(page.locator('#import-file')).toBeEnabled();
  await page.locator('#import-file').setInputFiles({
    name: 'catalog.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        school_id: 'school',
        source_id: 'registrar',
        revision: 1,
        fetched_at: '2026-11-15T00:00:00Z',
        objects: [],
        enrollments: [],
      }),
    ),
  });
  await page
    .getByRole('button', { name: all.catalog.previewImport, exact: true })
    .click();
  await expect(page.getByRole('cell', { name: 'c-new', exact: true })).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'c-conflict', exact: true }),
  ).toBeVisible();

  await page
    .locator('.ant-form-item')
    .filter({ hasText: all.catalog.changeFilter })
    .locator('.ant-select-selector')
    .click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')
    .filter({ hasText: all.catalog.changeState.conflict })
    .click();
  await expect
    .poll(() => new URL(page.url()).searchParams.get('state'))
    .toBe('conflict');
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.getByRole('cell', { name: 'c-new', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('cell', { name: 'c-conflict', exact: true }),
  ).toBeVisible();
  await fits(page, info);
});

test('administrator trust requires current owner consent and a confirmed command', async ({ page }, info) => {
  const all = catalogue(info); const m = all.storage;
  const instance = { ...storageExample.instances[0], adapter: 'bhpan', account_hint: '5***4', trusted: false };
  const writes = [];
  await page.route('**/api/v1/storage/operations**', async route => {
    const request = route.request();
    if (request.method() === 'POST') {
      const body = request.postDataJSON();
      expect(body.revision).toBe(instance.revision);
      writes.push({ body, key: request.headers()['idempotency-key'] });
      instance.trusted = body.action === 'trust';
      instance.revision++;
      return route.fulfill({ json: instance });
    }
    return route.fulfill({ json: { ...storageExample, instances: [instance] } });
  });
  await page.goto(`${base}/storage?lang=${info.project.metadata.locale}`);
  const trust = page.getByRole('button', { name: m.actions.trust, exact: true });
  await expect(trust).toBeDisabled();
  instance.trust_consent = { classes: ['quarantine', 'restricted'], scope: 'school', source: 'owner_session',
    until: '2099-12-31T23:59:59Z', recorded_at: '2026-11-24T00:00:00Z' };
  await page.getByRole('button', { name: all.common.refresh, exact: true }).click();
  await expect(trust).toBeEnabled();
  await trust.click();
  expect(writes).toHaveLength(0);
  await page.getByRole('dialog').getByRole('button', {name: all.common.confirm, exact: true}).click();
  const untrust = page.getByRole('button', { name: m.actions.untrust, exact: true });
  await expect(untrust).toBeVisible();
  await untrust.click();
  await page.getByRole('dialog').getByRole('button', {name: all.common.confirm, exact: true}).click();
  await expect(trust).toBeVisible();
  expect(writes.map(w => w.body.action)).toEqual(['trust','untrust']);
  expect(writes[0].key).toBeTruthy();
  expect(writes[0].key).not.toBe(writes[1].key);
});
