import { readFileSync } from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

test('directory display rules publish the current school policy', async ({ page }, info) => {
  await schoolSession(page);
  const locale = info.project.metadata.locale;
  const labels = JSON.parse(readFileSync(
    `apps/web-antd/src/locales/langs/${locale}/directoryProjection.json`, 'utf8',
  ));
  const { common } = JSON.parse(readFileSync(`apps/web-antd/src/locales/langs/${locale}/page.json`, 'utf8'));
  const time = '2026-12-04T16:00:00Z';
  const numbers = [
    'objects', 'courses', 'teachers', 'variants', 'relations', 'teaching_history', 'summaries',
    'documents', 'aliases', 'selections', 'rows', 'options', 'invalid_terms', 'bytes', 'storage_bytes', 'duration_ms',
  ];
  const marks = { teaching: 1, official: 1, both: 1, eligible: 1 };
  const policy = { cutoff_year: 2023, cutoff_season: 'autumn', hidden_category_names: ['Archived subject'] };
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

  const catalogChoices = [];
  await page.route('**/api/v1/catalog/admin/objects?**', async (route) => {
    const params = new URL(route.request().url()).searchParams;
    expect(params.get('school_id')).toBe('school');
    const after = params.get('after') ?? '';
    catalogChoices.push([params.get('kind'), params.get('q'), after]);
    const sports = Array.from({ length: 7 }, (_, index) => ({
      id: `synthetic-swimming-${index}`, kind: 'class', name: `Swimming ${index + 1}`, sports_project_code: `athletics-${index + 1}`,
    }));
    const items = {
      Astro: [
        { id: 'synthetic-astronomy', kind: 'category', name: 'Astronomy' },
        { id: 'synthetic-other', kind: 'category', name: 'Astronomy Abroad', school_id: 'other' },
      ],
      Phys: [{ id: 'synthetic-physics', kind: 'category', name: 'Physics' }],
      Swim: after ? [{ id: 'synthetic-swimming-next', kind: 'class', name: 'Swimming next', sports_project_code: 'athletics-next' }]
        : [...sports, { ...sports[0], id: 'synthetic-swimming-duplicate' }],
    };
    const matches = (items[params.get('q')] ?? []).map((item) => ({
      school_id: 'school', credits: null, aliases: [], revision: 1, updated_at: time, ...item,
    }));
    return route.fulfill({ json: { items: matches, next: params.get('q') === 'Swim' && !after ? 'sports-next' : '' } });
  });

  const base = process.env.STUHELPER_TEST_PREVIEW_URL ?? 'http://127.0.0.1:18786';
  await page.goto(`${base}/catalog/directory-projection?lang=${locale}`);
  await expect(page.getByRole('heading', { name: labels.title, exact: true })).toBeVisible();
  const year = page.getByLabel(labels.cutoffYear, { exact: true });
  const publish = page.getByRole('button', { name: labels.publish, exact: true });
  await expect(year).toHaveValue('2023');
  await expect(publish).toBeDisabled();
  const hidden = page.getByRole('combobox', { name: labels.hidden_category_names, exact: true });
  await hidden.click();
  await hidden.fill('Astro');
  const astronomy = page.getByText('Astronomy', { exact: true }).filter({ visible: true });
  await expect(astronomy).toBeVisible();
  await expect(page.getByText('Astronomy Abroad', { exact: true })).toHaveCount(0);
  const candidatesScreenshot = info.outputPath('directory-candidates.png');
  await page.screenshot({ path: candidatesScreenshot });
  await info.attach('directory-candidates', { path: candidatesScreenshot, contentType: 'image/png' });
  await astronomy.click();

  await page.getByRole('button', { name: labels.addAlias, exact: true }).click();
  const from = page.getByRole('combobox', { name: labels.aliasFrom, exact: true });
  await from.click();
  await from.fill('Phys');
  await page.getByText('Physics', { exact: true }).filter({ visible: true }).click();
  await page.getByRole('combobox', { name: labels.aliasTo, exact: true }).fill('Physical Sciences');

  await page.getByRole('checkbox', { name: labels.groupSports, exact: true }).check();
  await page.getByRole('combobox', { name: labels.sportsCategory, exact: true }).fill('Athletics');
  await page.getByRole('button', { name: labels.addProject, exact: true }).click();
  await page.getByLabel(labels.sportsProject, { exact: true }).fill('Swimming');
  const codes = page.getByRole('combobox', { name: labels.sportsCodes, exact: true });
  await codes.click();
  await codes.fill('Swim');
  await expect(page.getByText('Swimming 1 · athletics-1', { exact: true }).filter({ visible: true })).toBeVisible();
  await codes.press('Escape');
  await page.getByRole('button', { name: common.loadMore, exact: true }).click();
  await expect.poll(() => catalogChoices.at(-1)).toEqual(['class', 'Swim', 'sports-next']);
  await codes.click();
  await page.getByText('Swimming next · athletics-next', { exact: true }).filter({ visible: true }).click();
  expect(catalogChoices).toEqual(expect.arrayContaining([['category', 'Astro', ''], ['category', 'Phys', ''], ['class', 'Swim', '']]));

  await year.fill('2024');
  await publish.click();
  await expect(page.getByRole('status').filter({ hasText: labels.states.queued })).toBeVisible();
  expect(sent).toEqual([{
    body: { policy: {
      cutoff_year: 2024,
      cutoff_season: 'autumn',
      hidden_category_names: ['Archived subject', 'Astronomy'],
      category_aliases: [{ from: 'Physics', to: 'Physical Sciences' }],
      sports: {
        category_name: 'Athletics',
        projects: [{ key: expect.any(String), name: 'Swimming', source_codes: ['athletics-next'] }],
      },
    } },
    key: expect.any(String),
  }]);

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
