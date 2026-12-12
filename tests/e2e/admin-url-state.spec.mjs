import { readFileSync } from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';
import { teacherHomepageFixture } from './teacher-homepage-fixture.mjs';

const base = 'http://127.0.0.1:18786';

const storageOpsFixture = JSON.parse(readFileSync('tests/fixtures/storage-operations.example.json', 'utf8'));

async function installFixtures(targetPage, isNewTab = false) {
  const requests = {
    catalog: [],
    refunds: [],
    closures: [],
    audit: [],
    resources: [],
    resourceDetail: [],
    openApps: [],
    eventRetries: [],
    feedback: [],
    teacherUnmatched: [],
    legalDocs: [],
    legalVariables: [],
  };
  if (isNewTab) {
    await targetPage.route('**/api/v1/session/admin/navigation', route =>
      route.fulfill({ json: { all: true, paths: [] } }),
    );
    await targetPage.route('**/api/v1/system/capabilities', (route) =>
      route.fulfill({ json: { api_version: 1, capabilities: ['billing.manage', 'billing.commerce', 'open-platform.manage', 'moderation.feedback', 'storage.operations.manage', 'legal.manage'] } }),
    );
  }
  await schoolSession(targetPage, 'school', true, true, true);
  await targetPage.route('**/api/v1/catalog/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/objects')) {
      const kind = url.searchParams.get('kind') ?? '';
      if (kind === 'course' || kind === 'teacher') {
        requests.catalog.push({
          kind,
          q: url.searchParams.get('q') ?? '',
        });
      }
    }
    if (url.pathname.endsWith('/teacher-sites/unmatched')) {
      requests.teacherUnmatched.push(url.searchParams.get('reason') ?? '');
      return route.fulfill({ json: { items: [], next: '', total: 0, observed_at: null, reason_counts: {} } });
    }
    if (url.pathname.endsWith('/teacher-sites/refresh')) {
      return route.fulfill({ json: { counts: { eligible: 0, teaching: 0, official: 0, both: 0 }, latest: null } });
    }
    return route.fulfill({ json: { items: [], next: '' } });
  });
  await targetPage.route('**/api/v1/billing/admin/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/refunds')) {
      requests.refunds.push(url.searchParams.get('state') ?? '');
    }
    if (url.pathname.endsWith('/membership-plans')) {
      return route.fulfill({
        json: {
          items: [
            { id: 'plan-active', name: 'Active Plan', valid_seconds: 30 * 86_400, enabled: true, points: 100, ivory_minor: null, version: 1 },
            { id: 'plan-off', name: 'Disabled Plan', valid_seconds: 30 * 86_400, enabled: false, points: 50, ivory_minor: null, version: 1 },
          ],
          next: '',
        },
      });
    }
    return route.fulfill({ json: { items: [], next: '' } });
  });
  await targetPage.route('**/api/v1/storage/operations**', (route) =>
    route.fulfill({ json: storageOpsFixture }),
  );
  await targetPage.route('**/api/v1/storage/transfer-policy**', (route) =>
    route.fulfill({ status: 403, json: { code: 'forbidden' } }),
  );
  await targetPage.route('**/api/v1/admin/legal/variables**', (route) => {
    requests.legalVariables.push(route.request().url());
    return route.fulfill({ json: { items: [] } });
  });
  await targetPage.route('**/api/v1/admin/legal/documents**', (route) => {
    requests.legalDocs.push(route.request().url());
    return route.fulfill({ json: { items: [] } });
  });
  await targetPage.route('**/api/v1/profiles/admin/closures**', (route) => {
    const url = new URL(route.request().url());
    requests.closures.push({
      state: url.searchParams.get('state') ?? '',
      actionable: url.searchParams.get('actionable') ?? '',
    });
    return route.fulfill({ json: { items: [], next_cursor: '' } });
  });
  await targetPage.route('**/api/v1/platform/admin/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.includes('/operations')) {
      requests.audit.push({
        sources: url.searchParams.get('sources') ?? '',
        action: url.searchParams.get('action') ?? '',
      });
    }
    return route.fulfill({ json: { items: [], next_cursor: '', partial: false, unavailable_sources: [] } });
  });
  await targetPage.route('**/api/v1/resources/**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/res-42')) {
      requests.resourceDetail.push('res-42');
      return route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    if (url.searchParams.has('query') || url.pathname.includes('/manage')) {
      requests.resources.push(url.searchParams.get('query') ?? '');
    }
    return route.fulfill({ json: { items: [], next_cursor: '' } });
  });
  await targetPage.route('**/api/v1/open-platform/admin/apps**', (route) => {
    const url = new URL(route.request().url());
    requests.openApps.push(url.searchParams.get('state') ?? '');
    return route.fulfill({ json: { items: [], next_cursor: '' } });
  });
  await targetPage.route('**/api/v1/admin/event-retries**', (route) => {
    const url = new URL(route.request().url());
    requests.eventRetries.push(url.searchParams.get('source') ?? '');
    return route.fulfill({ json: { items: [], next_cursor: '' } });
  });
  const feedbackItem = {
    id: 'fb-1',
    sender: 'sender@example.test',
    subject: 'URL state check',
    body: 'Body text',
    authentication_results: 'spf=pass',
    suspicious: true,
    state: 'processing',
    assignee: '',
    note: '',
    revision: 1,
    received_at: '2026-11-15T00:00:00Z',
    closed_at: null,
    attachments: [],
    replies: [],
  };
  await targetPage.route('**/api/v1/moderation/feedback**', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/fb-1')) {
      return route.fulfill({ json: feedbackItem });
    }
    requests.feedback.push({
      state: url.searchParams.get('state') ?? '',
      suspicious: url.searchParams.get('suspicious') ?? '',
    });
    return route.fulfill({ json: { items: [feedbackItem], next_cursor: '' } });
  });
  return requests;
}

test('ADMIN-FULL-URL-01: admin list views restore filters from URL query across reload and new tab', async ({
  context,
  page,
}, info) => {
  const locale = info.project.metadata.locale;
  const messages = JSON.parse(readFileSync(`src/locales/${locale}.json`, 'utf8')).page;
  const reqs = await installFixtures(page);

  // Catalog: set query via UI -> URL updates -> reload preserves query & sends it to API
  await page.goto(`${base}/catalog?lang=${locale}&school=school`);
  await expect.poll(() => reqs.catalog.length).toBeGreaterThanOrEqual(1);
  const catalogInput = page.locator('#catalogview-field-1');
  await catalogInput.fill('Euler');
  await catalogInput.press('Enter');
  await expect(page).toHaveURL(/[?&]q=Euler/);
  const catalogDeepLink = page.url();
  const beforeReload = reqs.catalog.length;
  await page.reload();
  await expect(catalogInput).toHaveValue('Euler');
  await expect.poll(() => reqs.catalog.slice(beforeReload).some((r) => r.q === 'Euler')).toBe(true);

  // Same-route URL query update via popstate updates input & re-runs search
  const beforeSameRoute = reqs.catalog.length;
  await page.evaluate(() => {
    const next = new URL(window.location.href);
    next.searchParams.set('q', 'Gauss');
    window.history.pushState({}, '', next.toString());
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(catalogInput).toHaveValue('Gauss');
  await expect.poll(() => reqs.catalog.slice(beforeSameRoute).some((r) => r.q === 'Gauss')).toBe(true);

  // Catalog teacher mode: switching to teacher clears ?q= and searching a teacher name NEVER writes to URL
  await page.locator('.ant-radio-button-wrapper').filter({ hasText: messages.catalog.teachers }).click();
  await expect(page).toHaveURL(/[?&]kind=teacher/);
  expect(page.url()).not.toContain('q=Gauss');
  await catalogInput.fill('Prof. Hidden Catalog Name');
  await catalogInput.press('Enter');
  await expect.poll(() => reqs.catalog.some((r) => r.kind === 'teacher' && r.q === 'Prof. Hidden Catalog Name')).toBe(true);
  expect(page.url()).not.toContain('Hidden');
  expect(page.url()).not.toMatch(/[?&]q=/);

  // Catalog teacher mode: direct legacy link ?kind=teacher&q=LegacyTeacherName scrubs ?q= from URL and ignores it
  await page.goto(`${base}/catalog?lang=${locale}&school=school&kind=teacher&q=LegacyTeacherName`);
  await expect(page).toHaveURL(/[?&]kind=teacher/);
  await expect.poll(() => new URL(page.url()).searchParams.has('q')).toBe(false);
  await expect(page.locator('#catalogview-field-1')).toHaveValue('');

  // Open copied deep link in a brand-new tab and verify filter restoration
  const tabPage = await context.newPage();
  const tabReqs = await installFixtures(tabPage, true);
  const restored = tabPage.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/v1/catalog/admin/objects' && url.searchParams.get('q') === 'Euler' && response.ok();
  });
  await Promise.all([restored, tabPage.goto(catalogDeepLink)]);
  await expect(tabPage.locator('#catalogview-field-1')).toHaveValue('Euler');
  await expect.poll(() => tabReqs.catalog.some((r) => r.q === 'Euler')).toBe(true);
  await tabPage.close();
});

test('ADMIN-FULL-URL-01: worklists restore deep links and preserve unapplied edits', async ({
  page,
}, info) => {
  const locale = info.project.metadata.locale;
  const messages = JSON.parse(readFileSync(`src/locales/${locale}.json`, 'utf8')).page;
  const reqs = await installFixtures(page);

  // Deep-link restoration across Refunds (+ first school selection from unscoped URL stays ready), Closures, Access Audit (+ same-route action sync even when draft matches), Resources (+ selected drawer), Open Platform, and Event Retries
  await page.goto(`${base}/billing/refunds?lang=${locale}&state=awaiting_manual`);
  await expect.poll(() => reqs.refunds.includes('awaiting_manual')).toBe(true);
  await expect(page.getByText(messages.billing.refunds.empty)).toBeVisible();
  await page.evaluate(() => {
    const next = new URL(window.location.href);
    next.searchParams.set('school', 'school');
    window.history.pushState({}, '', next.toString());
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.getByText(messages.billing.refunds.empty)).toBeVisible();

  await page.goto(`${base}/system/closures?lang=${locale}&state=awaiting_assets&actionable=1`);
  await expect.poll(() => reqs.closures.some((r) => r.state === 'awaiting_assets' && r.actionable === 'true')).toBe(true);

  await page.goto(`${base}/system/audit?lang=${locale}&sources=catalog,reviews&action=catalog.merge`);
  await expect.poll(() => reqs.audit.some((r) => r.sources === 'catalog,reviews' && r.action === 'catalog.merge')).toBe(true);
  // Type unsubmitted draft matching the next URL param to verify same-route navigation still reloads against applied params
  await page.locator('#audit-action').fill('catalog.update');
  const beforeAuditSameRoute = reqs.audit.length;
  await page.evaluate(() => {
    const next = new URL(window.location.href);
    next.searchParams.set('action', 'catalog.update');
    window.history.pushState({}, '', next.toString());
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('#audit-action')).toHaveValue('catalog.update');
  await expect.poll(() => reqs.audit.slice(beforeAuditSameRoute).some((r) => r.action === 'catalog.update')).toBe(true);

  await page.goto(`${base}/resources?lang=${locale}&school=school&q=Calculus&selected=res-42`);
  await expect(page.locator('#resourcesview-field-1')).toHaveValue('Calculus');
  await expect.poll(() => reqs.resources.includes('Calculus')).toBe(true);
  await expect.poll(() => reqs.resourceDetail.includes('res-42')).toBe(true);
  await expect(page).toHaveURL(/[?&]selected=res-42/);

  await page.goto(`${base}/open-platform?lang=${locale}&state=active`);
  await expect.poll(() => reqs.openApps.includes('active')).toBe(true);

  await page.goto(`${base}/system/event-retries?lang=${locale}&source=catalog`);
  await expect.poll(() => reqs.eventRetries.includes('catalog')).toBe(true);

  // Feedback: ?state= filters the list and editing detail state draft MUST NOT mutate URL ?state=
  await page.goto(`${base}/moderation/feedback?lang=${locale}&state=processing&suspicious=true`);
  await expect.poll(() => reqs.feedback.some((r) => r.state === 'processing' && r.suspicious === 'true')).toBe(true);
  await page.getByRole('button').filter({ hasText: 'URL state check' }).click();
  await page.getByRole('combobox', { name: messages.feedback.state, exact: true }).press('ArrowDown');
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByTitle(messages.feedback.resolved, { exact: true })
    .click();
  await expect(page).toHaveURL(/[?&]state=processing/);
});

test('ADMIN-FULL-URL-01: storage and configuration preserve filters and omit private lookups', async ({
  page,
}, info) => {
  const locale = info.project.metadata.locale;
  const messages = JSON.parse(readFileSync(`src/locales/${locale}.json`, 'utf8')).page;
  const reqs = await installFixtures(page);

  await page.goto(`${base}/storage?lang=${locale}&tab=objects`);
  await expect(page).toHaveURL(/[?&]tab=objects/);
  await page.reload();
  await expect(page).toHaveURL(/[?&]tab=objects/);
  await expect(page.getByRole('tab', { name: messages.storage.objects })).toHaveAttribute('aria-selected', 'true');

  await page.goto(`${base}/catalog/teacher-sites?lang=${locale}&school=school&reason=unit_mismatch`);
  await expect.poll(() => reqs.teacherUnmatched.includes('unit_mismatch')).toBe(true);
  await page.reload();
  await expect(page).toHaveURL(/[?&]reason=unit_mismatch/);

  await page.goto(`${base}/billing/memberships?lang=${locale}&status=enabled`);
  await expect(page.getByText('Active Plan')).toBeVisible();
  await expect(page.getByText('Disabled Plan')).toHaveCount(0);
  await page.reload();
  await expect(page).toHaveURL(/[?&]status=enabled/);
  await expect(page.getByText('Active Plan')).toBeVisible();
  await expect(page.getByText('Disabled Plan')).toHaveCount(0);

  await page.goto(`${base}/system/legal/variables?lang=${locale}&key=site_name`);
  await expect(page).toHaveURL(/[?&]key=site_name/);
  await expect.poll(() => reqs.legalDocs.length).toBeGreaterThanOrEqual(1);
  await page.reload();
  await expect(page).toHaveURL(/[?&]key=site_name/);

  // Billing Account: ?tab= persists non-PII tab selection while user search PII never leaks into URL
  await page.route('**/api/v1/information-query/users**', (route) =>
    route.fulfill({ json: { items: [], next_cursor: '' } }),
  );
  await page.goto(`${base}/billing/accounts?lang=${locale}&tab=ledger`);
  const accountSearch = page.locator('#billing-user');
  await accountSearch.fill('20261234@example.edu');
  await accountSearch.press('Enter');
  await expect(page).toHaveURL(/[?&]tab=ledger/);
  expect(page.url()).not.toContain('20261234');
  expect(page.url()).not.toContain('example.edu');

  // Teacher matching: teacher/site search queries must NEVER appear in the URL
  await teacherHomepageFixture(page);
  await page.goto(`${base}/catalog/teacher-sites/matching?lang=${locale}&school=school&siteStatus=decided`);
  const teacherSearchInput = page.getByRole('textbox', { name: messages.teacherHomepage.match.searchTeachers });
  await teacherSearchInput.fill('Secret Teacher Name');
  await teacherSearchInput.press('Enter');
  await expect(page).toHaveURL(/[?&]siteStatus=decided/);
  expect(page.url()).not.toContain('Secret');
  expect(page.url()).not.toContain('teacherQuery');
  expect(page.url()).not.toContain('siteQuery');
});
