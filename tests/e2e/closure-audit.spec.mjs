import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = process.env.STUHELPER_CLOSURE_PREVIEW ?? 'http://127.0.0.1:18786';
const endpoint = '/api/v1/profiles/admin/closures/audit';
const id = (suffix) => `00000000-0000-4000-8000-${String(suffix).padStart(12, '0')}`;
const event = (idNumber) => ({
  id: idNumber,
  closure_id: id(idNumber),
  action: 'request',
  profile_id: id(idNumber + 100),
  created_at: '2026-11-01T14:00:00Z',
});

test('closure audit filters and pages records and clears them when read permission is revoked', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const all = JSON.parse(fs.readFileSync(`apps/web-antd/src/locales/langs/${locale}/page.json`, 'utf8'));
  await schoolSession(page, 'school', false);
  await page.route('**/api/v1/catalog/**', route => route.fulfill({
    status: 403, json: { code: 'forbidden' },
  }));
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({
    json: { api_version: 1, capabilities: ['profiles.manage'] },
  }));
  const newest = event(10);
  const previous = event(9);
  const stale = event(8);
  const selected = { ...event(6), closure_id: previous.closure_id, action: 'approve' };
  const requestedFilters = [];
  let releaseLate;
  const late = new Promise(resolve => { releaseLate = resolve; });
  let permitted = true;
  await page.route(`**${endpoint}**`, async (route) => {
    const request = route.request();
    expect(request.method()).toBe('GET');
    const { searchParams } = new URL(request.url());
    expect(searchParams.get('limit')).toBe('50');
    requestedFilters.push(searchParams.get('closure_id'));
    if (!permitted) {
      return route.fulfill({ status: 403, json: { code: 'forbidden' } });
    }
    switch (searchParams.get('after')) {
      case 'older': {
        return route.fulfill({ json: { items: [previous], next_cursor: 'pending' } });
      }
      case 'pending': {
        await late;
        return route.fulfill({ json: { items: [stale] } }).catch(() => {});
      }
      default: {
        return route.fulfill({ json: searchParams.get('closure_id') === selected.closure_id
          ? { items: [selected], next_cursor: 'selected-older' }
          : { items: [newest], next_cursor: 'older' } });
      }
    }
  });

  try {
    await page.goto(`${base}/system/closure-audit?lang=${locale}`);
    await expect(page.getByRole('table').getByText(newest.closure_id.slice(-8), { exact: true })).toBeVisible();
    await expect(page.getByText(newest.profile_id, { exact: true })).toHaveCount(0);
    await expect(page.getByText(newest.closure_id, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: all.closureAudit.title, exact: true })).toBeVisible();
    const more = page.getByRole('button', { name: all.common.loadMore, exact: true });
    await more.click();
    await expect(page.getByRole('table').getByText(previous.closure_id.slice(-8), { exact: true })).toBeVisible();
    const requested = page.waitForRequest(request => new URL(request.url()).searchParams.get('after') === 'pending');
    await more.click();
    await requested;
    const chooseCase = page.getByRole('combobox', { name: all.closureAudit.requestFilter, exact: true });
    await chooseCase.press('ArrowDown');
    await chooseCase.fill(previous.closure_id.slice(-8));
    const option = page.locator('.ant-select-dropdown:visible .ant-select-item-option-content')
      .filter({ hasText: previous.closure_id.slice(-8) });
    await expect(option).toContainText(all.closureAudit.actions.request);
    await option.click();
    await expect.poll(() => requestedFilters.includes(previous.closure_id)).toBe(true);
    await expect(page.getByRole('table').getByText(all.closureAudit.actions.approve, { exact: true })).toBeVisible();
    await expect(page.getByText(selected.profile_id, { exact: true })).toHaveCount(0);
    await expect(page.getByText(selected.closure_id, { exact: true })).toHaveCount(0);
    releaseLate();
    for (const item of [newest, stale]) {
      await expect(page.getByRole('table').getByText(item.closure_id.slice(-8), { exact: true })).toHaveCount(0);
    }
    await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

    permitted = false;
    await more.click();
    await expect(page.getByRole('alert')).toContainText(all.errors.forbidden);
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(chooseCase).toHaveCount(0);
    await expect(more).toHaveCount(0);
  } finally {
    releaseLate();
  }
});
