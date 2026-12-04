import { readFileSync } from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

test('directory display rules publish the current school policy', async ({ page }, info) => {
  await schoolSession(page);
  const locale = info.project.metadata.locale;
  const labels = JSON.parse(readFileSync(
    `apps/web-antd/src/locales/langs/${locale}/directoryProjection.json`, 'utf8',
  ));
  const time = '2026-12-04T16:00:00Z';
  const numbers = [
    'objects', 'courses', 'teachers', 'variants', 'relations', 'teaching_history', 'summaries',
    'documents', 'aliases', 'selections', 'rows', 'options', 'invalid_terms', 'bytes', 'storage_bytes', 'duration_ms',
  ];
  const marks = { teaching: 1, official: 1, both: 1, eligible: 1 };
  const policy = { cutoff_year: 2023, cutoff_season: 'autumn' };
  const report = {
    ...Object.fromEntries(numbers.map((name) => [name, 1])), marks,
    version: 1, policy, built_at: time,
  };
  const state = { published: report, latest_failure: null, latest_run: null, source_revision: 1, published_revision: 1, source_revision_lag: 0, pending_rebuild: false };
  const sent = [];
  await page.route('**/api/v1/catalog/admin/schools/*/directory-projection', async (route) => {
    const request = route.request();
    expect(new URL(request.url()).pathname).toContain('/schools/school/');
    if (request.method() === 'GET') return route.fulfill({ json: state });
    const body = request.postDataJSON();
    sent.push({ body, key: request.headers()['idempotency-key'] });
    state.pending_rebuild = true;
    state.latest_run = {
      id: 'synthetic-run', school_id: 'school', status: 'queued', policy: body.policy,
      requested_at: time, deadline_at: '2026-12-04T16:15:00Z', started_at: null,
      finished_at: null, duration_ms: 0, version: null, failure_reason: '',
    };
    return route.fulfill({ status: 202, json: state.latest_run });
  });

  await page.goto(`http://127.0.0.1:18786/catalog/directory-projection?lang=${locale}`);
  await expect(page.getByRole('heading', { name: labels.title, exact: true })).toBeVisible();
  const year = page.getByLabel(labels.cutoffYear, { exact: true });
  const publish = page.getByRole('button', { name: labels.publish, exact: true });
  await expect(year).toHaveValue('2023');
  await expect(publish).toBeDisabled();
  await year.fill('2024');
  await publish.click();
  await expect(page.getByRole('status').filter({ hasText: labels.states.queued })).toBeVisible();
  expect(sent).toEqual([{ body: { policy: { cutoff_year: 2024, cutoff_season: 'autumn' } }, key: expect.any(String) }]);

  state.pending_rebuild = false;
  state.published = { ...report, version: 2, policy: state.latest_run.policy };
  state.latest_run = { ...state.latest_run, status: 'succeeded', started_at: time, finished_at: time, version: 2 };
  await page.getByRole('button', { name: labels.refresh, exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: labels.states.succeeded })).toBeVisible();
  await expect(year).toHaveValue('2024');
  await expect(publish).toBeDisabled();
  if (locale === 'ar-EG') await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await info.attach('directory-projection', { body: await page.screenshot(), contentType: 'image/png' });
});
