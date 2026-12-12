import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = 'http://127.0.0.1:18786';
const readAll = (locale) => JSON.parse(fs.readFileSync(`src/locales/${locale}.json`, 'utf8'));

test('ADMIN-OVERVIEW-01 & Cmd+K: User 360 overview renders authorized domains in one request and handles partial degradation', async ({
  page,
}, info) => {
  await schoolSession(page);
  const locale = info.project.metadata.locale;
  const messages = readAll(locale);

  let overviewCalls = 0;
  let userOverviewCalls = 0;
  let searchCalls = 0;
  await page.route('**/api/v1/system/capabilities', (route) =>
    route.fulfill({
      json: {
        api_version: 1,
        capabilities: ['information-query.query', 'billing.manage', 'qq-binding.manage', 'guard.evidence.read'],
      },
    }),
  );
  await page.route('**/api/v1/admin/overview**', (route) => {
    overviewCalls += 1;
    return route.fulfill({
      json: {
        school_id: 'schoolB',
        generated_at: '2026-12-09T12:00:00Z',
        pending_reviews: 5,
        guard_tide_mode: 'normal',
        modules: [{ id: 'platform', state: 'ready', health: 'available', ready: true }],
        degraded_modules: [],
      },
    });
  });

  await page.route('**/api/v1/information-query/users/search', (route) => {
    searchCalls += 1;
    return route.fulfill({
      json: {
        has_more: false,
        items: [
          {
            account: 'Y2FzZG9vcg:dXNlci0zNjAtZGVtbw',
            nickname: 'Alice360',
            short_id: 'A360',
            school: 'School B',
          },
        ],
      },
    });
  });

  await page.route('**/api/v1/admin/users/*/overview**', (route) => {
    userOverviewCalls += 1;
    return route.fulfill({
      json: {
        principal: 'Y2FzZG9vcg:dXNlci0zNjAtZGVtbw',
        school_id: 'schoolB',
        generated_at: '2026-12-09T12:00:00Z',
        account: { authorized: true, status: 'active', active_sessions: 2 },
        verification: { authorized: true, student_active: true, teacher_active: false, student_schools: ['schoolB'] },
        profile: { authorized: true, profile_id: 'prof-1', nickname: 'Alice360' },
        qq_binding: { authorized: false },
        content: { authorized: true, review_count: 7, resource_count: 3 },
        billing: { authorized: true, degraded: true, ivory_minor: 1230 },
        guard: { authorized: true, degraded: true, open_cases: 0 },
        degraded_domains: ['billing', 'guard'],
      },
    });
  });

  await page.goto(`${base}/?lang=${locale}&school=schoolB`);
  await expect(page.getByTestId('overview-todo-grid')).toBeVisible();
  expect(overviewCalls).toBe(1);

  const command = page.getByTestId('shell-command-trigger');
  const tide = page.getByTestId('shell-health-badge').locator('.ant-tag').first();
  await expect(tide).toBeVisible();
  const overviewTide = page.getByTestId('overview-tide');
  await expect(overviewTide).toBeVisible();
  const iconButtons = page.locator('.ant-layout-header button:visible').filter({ has: page.locator('svg.lucide') });
  expect(await iconButtons.count()).toBeGreaterThan(1);
  for (const control of [command, tide, overviewTide, ...await iconButtons.all()]) {
    const aligned = await control.evaluate((element) => {
      const frame = element.getBoundingClientRect();
      const visible = [...element.children].map(child => child.getBoundingClientRect()).filter(rect => rect.width > 0);
      return visible.every(rect => rect.top >= frame.top - 1 && rect.bottom <= frame.bottom + 1
        && Math.abs((rect.top + rect.bottom - frame.top - frame.bottom) / 2) <= 2);
    });
    expect(aligned, 'header icons, labels and shortcuts fit on one centered line').toBe(true);
  }

  // Open Cmd+K palette, resolve student ID via server search, preserve ?school=schoolB
  await page.getByTestId('shell-command-trigger').click();
  const palette = page.getByTestId('command-palette-modal');
  await expect(palette).toBeVisible();
  await palette.locator('input').fill('20230001');
  const candidateButton = palette.locator('ul button', { hasText: 'Alice360' });
  await expect(candidateButton).toBeVisible();
  // An asynchronous match must not displace the lookup action under the pointer.
  await expect(palette.getByRole('option').first()).toContainText('20230001');
  await candidateButton.click();

  await expect(page).toHaveURL(/\/users\/Y2FzZG9vcg%3AdXNlci0zNjAtZGVtbw\?.*school=schoolB/);
  await expect(page.getByTestId('user-domain-account')).toBeVisible();
  await expect(page.getByTestId('user-domain-profile')).toContainText('Alice360');
  await expect(page.locator('main header').first()).not.toContainText('Y2FzZG9vcg:dXNlci0zNjAtZGVtbw');
  await expect(page.getByTestId('user-domain-billing')).toContainText(
    messages.page.billing.ivoryAmount.replace('{amount}', new Intl.NumberFormat(locale, { minimumFractionDigits: 2 }).format(12.3)),
  );
  await expect(page.getByTestId('user-domain-qq')).toHaveCount(0);
  await expect(page.getByTestId('user-overview-degraded')).toBeVisible();
  await expect(page.getByTestId('user-overview-jumps')).toBeVisible();
  // Degraded guard domain must show unknown/notProvided rather than a green "No" badge
  await expect(page.getByTestId('user-domain-guard')).toContainText(messages.page.common.notProvided);
  expect(searchCalls).toBeGreaterThanOrEqual(1);
  expect(userOverviewCalls).toBe(1);

  await page.getByTestId('shell-command-trigger').click();
  await palette.locator('input').fill('lookup-example-246');
  await palette.locator('ul button', { hasText: 'lookup-example-246' }).first().click();
  await expect(page).toHaveURL(/system\/lookup/);
  expect(page.url()).not.toContain('lookup-example-246');
  await expect(page.locator('main').getByText('Alice360', { exact: false }).first()).toBeVisible();
});

test('POLICY-SCHEMA-01 & URL-STATE-01: Dynamic Policy Center validates bounds/reason, handles 409 conflict, saves with diff and rolls back', async ({
  page,
}, info) => {
  await schoolSession(page);
  const locale = info.project.metadata.locale;
  const messages = readAll(locale);

  const descriptors = [
    {
      key: 'reviews.edit_withdraw_window_seconds',
      module: 'reviews',
      scope: 'school_overridable',
      value_type: 'duration_seconds',
      unit: 'seconds',
      default: 300,
      min: 60,
      max: 3600,
      title_key: 'policy.reviews.edit_withdraw_window_seconds.title',
      description_key: 'policy.reviews.edit_withdraw_window_seconds.description',
    },
    {
      key: 'resources.max_tags_per_item',
      module: 'resources',
      scope: 'global',
      value_type: 'int',
      default: 5,
      min: 1,
      max: 20,
      title_key: 'policy.resources.max_tags_per_item.title',
      description_key: 'policy.resources.max_tags_per_item.description',
    },
  ];
  let currentValue = 300;
  let currentRevision = 1;
  let failConflictOnce = true;
  let rollbackCalls = 0;
  const revisions = [
    {
      revision: 1,
      value: 300,
      previous_value: 180,
      updated_by: 'admin-init',
      reason: 'Initial baseline window',
      updated_at: '2026-12-08T10:00:00Z',
    },
  ];

  await page.route('**/api/v1/platform/admin/policies/schema**', (route) =>
    route.fulfill({ json: descriptors }),
  );
  await page.route('**/api/v1/platform/admin/policies', (route) =>
    route.fulfill({
      json: [
        {
          key: 'reviews.edit_withdraw_window_seconds',
          value: currentValue,
          revision: currentRevision,
          source: 'global',
        },
        {
          key: 'resources.max_tags_per_item',
          value: 5,
          revision: 1,
          source: 'global',
        },
      ],
    }),
  );
  await page.route('**/api/v1/platform/admin/policies/*/revisions**', (route) =>
    route.fulfill({ json: revisions }),
  );
  await page.route('**/api/v1/platform/admin/policies/*/rollback**', async (route) => {
    rollbackCalls += 1;
    const body = route.request().postDataJSON();
    const target = revisions.find((r) => r.revision === body.target_revision);
    const prev = currentValue;
    currentValue = target ? target.value : 300;
    currentRevision += 1;
    revisions.unshift({
      revision: currentRevision,
      value: currentValue,
      previous_value: prev,
      updated_by: 'admin-e2e',
      reason: body.reason,
      updated_at: '2026-12-09T12:10:00Z',
    });
    return route.fulfill({
      json: {
        key: 'reviews.edit_withdraw_window_seconds',
        value: currentValue,
        revision: currentRevision,
        source: 'global',
      },
    });
  });
  const retried = [];
  await page.route('**/api/v1/platform/admin/policies/reviews.edit_withdraw_window_seconds**', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON();
    if (failConflictOnce) {
      failConflictOnce = false;
      currentValue = 360; // Concurrent admin updated to 6 min
      currentRevision = 2;
      return route.fulfill({
        status: 409,
        json: {
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'revision_conflict',
          request_id: 'req-conflict',
        },
      });
    }
    retried.push(route.request().headers()['idempotency-key']);
    if (retried.length === 1) return route.abort('failed');
    const prev = currentValue;
    currentValue = body.value;
    currentRevision += 1;
    revisions.unshift({
      revision: currentRevision,
      value: currentValue,
      previous_value: prev,
      updated_by: 'admin-e2e',
      reason: body.reason,
      updated_at: '2026-12-09T12:05:00Z',
    });
    return route.fulfill({
      json: {
        key: 'reviews.edit_withdraw_window_seconds',
        value: currentValue,
        revision: currentRevision,
        source: 'global',
      },
    });
  });

  // URL-STATE-01: Deep link & reload persistence for ?module=reviews
  await page.goto(`${base}/system/policies?lang=${locale}&module=reviews`);
  const card = page.getByTestId('policy-card-reviews.edit_withdraw_window_seconds');
  await expect(card).toBeVisible();
  await expect(page.getByTestId('policy-card-resources.max_tags_per_item')).toHaveCount(0);
  await page.reload();
  await expect(page).toHaveURL(/module=reviews/);
  await expect(card).toBeVisible();
  await expect(page.getByTestId('policy-card-resources.max_tags_per_item')).toHaveCount(0);

  // Out-of-bounds value (999 min > 3600 s max) disables Save
  const input = card.locator('input[role="spinbutton"]');
  const saveButton = page.getByTestId('policy-save-reviews.edit_withdraw_window_seconds');
  await input.fill('999');
  await input.blur();
  await expect(saveButton).toBeDisabled();

  // Valid value 10 min (600s) enables Save
  await input.fill('10');
  await input.blur();
  await expect(saveButton).toBeEnabled();

  await saveButton.click();
  const modalBody = page.getByTestId('policy-diff-modal');
  await expect(modalBody).toBeVisible();
  const modalRoot = page.locator('.ant-modal-content:visible').last();

  // Empty reason rejected client-side before sending
  await modalRoot.getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true }).click();
  await expect(page.getByTestId('policy-error-alert')).toBeVisible();

  // Valid reason hits 409 conflict (server moved to 6 min); reload keeps 10 min draft intact for comparison
  await page.getByTestId('policy-reason-input').fill('Extend edit window for ticket #101');
  await modalRoot.getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true }).click();
  await expect(page.getByTestId('policy-conflict-alert')).toBeVisible();
  await page.getByTestId('policy-conflict-alert').getByRole('button').click();
  await expect(page.getByTestId('policy-conflict-alert')).toHaveCount(0);
  await expect(modalBody).toBeVisible();
  await expect(modalBody).toContainText('360');
  await expect(modalBody).toContainText('600');

  // Reopening the same write after a lost reply preserves its idempotency key.
  await modalRoot.getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true }).click();
  await expect(page.getByTestId('policy-error-alert')).toBeVisible();
  await modalRoot.locator('.ant-modal-close').click();
  await expect(modalBody).toBeHidden();
  await saveButton.click();
  await page.getByTestId('policy-reason-input').fill('Extend edit window for ticket #101');
  await modalRoot.getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true }).click();
  await expect(modalBody).toBeHidden();
  await expect(page.getByTestId('policy-save-success')).toBeVisible();
  expect(retried[0]).toBeTruthy();
  expect(retried).toEqual([retried[0], retried[0]]);
  expect(currentValue).toBe(600);
  expect(currentRevision).toBe(3);

  // Open history drawer and rollback to revision 1
  await page.getByTestId('policy-history-reviews.edit_withdraw_window_seconds').click();
  const drawer = page.getByTestId('policy-history-drawer');
  await expect(drawer).toBeVisible();
  await page.getByTestId('policy-rollback-reason-input').fill('Rollback to baseline 5m');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByTestId('policy-rollback-1').click();
  expect(rollbackCalls).toBe(0);
  page.once('dialog', dialog => dialog.accept());
  await page.getByTestId('policy-rollback-1').click();
  await expect.poll(() => rollbackCalls).toBe(1);
  expect(currentValue).toBe(300);
  expect(currentRevision).toBe(4);
});

test('ADMIN-MOD-KEY-01: Moderation queue supports J/K/Space/A keyboard flow and syncs ?selected= URL state', async ({
  page,
}, info) => {
  // Desktop split-pane keyboard workflow
  test.skip(info.project.name.startsWith('mobile-'), 'Desktop master-detail keyboard workflow');
  await schoolSession(page);
  const locale = info.project.metadata.locale;

  const tasks = [
    {
      id: 'task-k1',
      school_id: 'school',
      content_kind: 'review',
      submission: { object_id: 'EnTrY0000001', kind: 'review', reason: 'New review', evidence: [] },
      object_revision: 1,
      revision: 1,
      state: 'waiting',
      created_at: '2026-12-09T10:00:00Z',
      updated_at: '2026-12-09T10:00:00Z',
    },
    {
      id: 'task-k2',
      school_id: 'school',
      content_kind: 'review',
      submission: { object_id: 'EnTrY0000002', kind: 'review', reason: 'Second review', evidence: [] },
      object_revision: 1,
      revision: 1,
      state: 'waiting',
      created_at: '2026-12-09T10:05:00Z',
      updated_at: '2026-12-09T10:05:00Z',
    },
  ];
  const entries = {
    EnTrY0000001: {
      id: 'EnTrY0000001',
      root_id: 'EnTrY0000001',
      school_id: 'school',
      state: 'pending',
      anonymous: false,
      featured: false,
      author_handle: 'stu-1',
      revision: 1,
      created_at: '2026-12-09T10:00:00Z',
      published_at: null,
      input: {
        kind: 'course',
        target_id: 'course-1',
        term_id: 'term-1',
        title: 'First Keyboard Review',
        body: 'Detailed body of the first review for keyboard zoom preview.',
        teacher_ids: [],
        ratings: [5, 5, 3, 3, 4],
        signed: true,
      },
    },
    EnTrY0000002: {
      id: 'EnTrY0000002',
      root_id: 'EnTrY0000002',
      school_id: 'school',
      state: 'pending',
      anonymous: false,
      featured: false,
      author_handle: 'stu-2',
      revision: 1,
      created_at: '2026-12-09T10:05:00Z',
      published_at: null,
      input: {
        kind: 'course',
        target_id: 'course-1',
        term_id: 'term-1',
        title: 'Second Keyboard Review',
        body: 'Body of the second review.',
        teacher_ids: [],
        ratings: [4, 4, 3, 3, 4],
        signed: true,
      },
    },
  };

  let decisionCalls = 0;
  await page.route('**/api/v1/system/capabilities', (route) =>
    route.fulfill({ json: { api_version: 1, capabilities: ['moderation.tasks'] } }),
  );
  await page.route('**/api/v1/moderation/tasks?*', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/v1/moderation/tasks/summary**', (route) =>
    route.fulfill({ json: { counts: [] } }),
  );
  await page.route('**/api/v1/moderation/tasks/page**', (route) =>
    route.fulfill({ json: { items: tasks.filter((t) => t.state === 'waiting'), next_cursor: '' } }),
  );
  await page.route('**/api/v1/moderation/tasks/task-k*/decisions', (route) => {
    decisionCalls += 1;
    const id = new URL(route.request().url()).pathname.split('/').at(-2);
    const task = tasks.find((t) => t.id === id);
    if (task) task.state = 'applied';
    return route.fulfill({ json: task });
  });
  await page.route('**/api/v1/moderation/tasks/task-k*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return route.fulfill({ json: tasks.find((t) => t.id === id) });
  });
  await page.route('**/api/v1/reviews/admin/entries/*/history**', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/v1/reviews/admin/entries/*/versions**', (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route('**/api/v1/reviews/admin/entries/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return route.fulfill({ json: entries[id] });
  });
  await page.route('**/api/v1/catalog/objects**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith('/lookup')) {
      return route.fulfill({ json: { items: [], missing_ids: [] } });
    }
    return route.fulfill({ json: { items: [], next: '' } });
  });

  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  await expect(page.getByText('New review')).toBeVisible();

  // Press J to select first task -> URL updates to ?selected=task-k1 & split detail opens
  await page.keyboard.press('j');
  await expect(page).toHaveURL(/selected=task-k1/);
  await expect(page.getByTestId('moderation-split-detail')).toContainText('First Keyboard Review');

  // Press J again -> moves to task-k2; press K -> returns to task-k1
  await page.keyboard.press('j');
  await expect(page).toHaveURL(/selected=task-k2/);
  await expect(page.getByTestId('moderation-split-detail')).toContainText('Second Keyboard Review');
  await page.keyboard.press('k');
  await expect(page).toHaveURL(/selected=task-k1/);
  await expect(page.getByTestId('moderation-split-detail')).toContainText('First Keyboard Review');

  // Press Space -> opens zoomed preview modal, Escape closes it
  await page.keyboard.press('Space');
  await expect(page.getByTestId('moderation-preview-modal')).toContainText(
    'Detailed body of the first review for keyboard zoom preview.',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('moderation-preview-modal')).toBeHidden();

  // Press A -> approves task-k1, advances automatically to task-k2, AND updates ?selected=task-k2
  await page.keyboard.press('a');
  await expect(page.getByTestId('moderation-split-detail')).toContainText('Second Keyboard Review');
  await expect(page).toHaveURL(/selected=task-k2/);
  expect(decisionCalls).toBe(1);

  // Press R -> selects reject action and focuses reason input; typing 'a' inside input must not fire approve
  await page.keyboard.press('r');
  await page.keyboard.type('a');
  expect(decisionCalls).toBe(1);
});

test('Policy Center drops delayed 401 from prior school override write without signing out current session', async ({
  page,
}, info) => {
  await schoolSession(page, 'school-a');
  const locale = info.project.metadata.locale;
  const messages = readAll(locale);
  const descriptors = [
    {
      key: 'reviews.edit_withdraw_window_seconds',
      module: 'reviews',
      scope: 'school_overridable',
      value_type: 'duration_seconds',
      unit: 'seconds',
      default: 300,
      min: 60,
      max: 3600,
      title_key: 'policy.reviews.edit_withdraw_window_seconds.title',
      description_key: 'policy.reviews.edit_withdraw_window_seconds.description',
    },
  ];
  let writeOutcome = '401';
  let releaseSchoolAWrite;
  const policyReads = [];
  await page.route('**/api/v1/platform/admin/policies/schema**', (route) =>
    route.fulfill({ json: descriptors }),
  );
  await page.route('**/api/v1/platform/admin/policies?**', (route) => {
    const sid = new URL(route.request().url()).searchParams.get('school_id') ?? '';
    policyReads.push(sid);
    return route.fulfill({
      json: [
        {
          key: 'reviews.edit_withdraw_window_seconds',
          value: sid === 'school-b' ? 420 : 300,
          revision: 1,
          source: sid ? 'school' : 'global',
        },
      ],
    });
  });
  await page.route('**/api/v1/platform/admin/policies', (route) =>
    route.fulfill({
      json: [
        {
          key: 'reviews.edit_withdraw_window_seconds',
          value: 300,
          revision: 1,
          source: 'global',
        },
      ],
    }),
  );
  await page.route('**/api/v1/platform/admin/policies/reviews.edit_withdraw_window_seconds**', async (route) => {
    if (route.request().method() !== 'PUT') return route.fallback();
    const body = route.request().postDataJSON();
    await new Promise((resolve) => { releaseSchoolAWrite = resolve; });
    if (writeOutcome === '200') {
      return route.fulfill({
        json: {
          key: 'reviews.edit_withdraw_window_seconds',
          value: body.value,
          revision: 2,
          source: 'school',
        },
      });
    }
    return route.fulfill({ status: 401, json: { code: 'unauthenticated' } });
  });

  await page.goto(`${base}/system/policies?lang=${locale}&school=school-a&scope=school`);
  const card = page.getByTestId('policy-card-reviews.edit_withdraw_window_seconds');
  await expect(card).toBeVisible();
  const input = card.locator('input[role="spinbutton"]');
  await input.fill('10');
  await input.blur();
  await page.getByTestId('policy-save-reviews.edit_withdraw_window_seconds').click();
  await page.getByTestId('policy-reason-input').fill('School A policy window test');
  await page.locator('.ant-modal-content:visible').last()
    .getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true })
    .click();
  await expect.poll(() => typeof releaseSchoolAWrite).toBe('function');

  // 1. Switch to global scope ("全站默认") while school A's write is in flight -> delayed 401 MUST NOT sign out.
  await page.locator('.ant-modal-content:visible').last().locator('.ant-modal-close').click();
  const globalScope = page.getByRole('button', { name: messages.policyCenter.scope.global, exact: true });
  page.once('dialog', dialog => dialog.dismiss());
  await globalScope.click();
  await expect(input).toHaveValue('10');
  await expect(globalScope).not.toHaveClass(/ant-btn-primary/);
  page.once('dialog', dialog => dialog.accept());
  await globalScope.click();
  await expect(page.getByRole('button', { name: messages.policyCenter.scope.global, exact: true })).toHaveClass(/ant-btn-primary/);
  releaseSchoolAWrite();
  releaseSchoolAWrite = undefined;
  await expect(card).toBeVisible();
  await expect(page.getByText(messages.page.errors.unauthenticated, { exact: true })).toHaveCount(0);

  // 2. Switch back to school A, start a new school-scoped write, then switch to school B -> delayed 401 MUST NOT sign out.
  await page.getByRole('button', { name: messages.policyCenter.scope.school.replace('{school}', 'school-a'), exact: true }).click();
  await input.fill('12');
  await input.blur();
  await page.getByTestId('policy-save-reviews.edit_withdraw_window_seconds').click();
  await page.getByTestId('policy-reason-input').fill('School A second policy window test');
  await page.locator('.ant-modal-content:visible').last()
    .getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true })
    .click();
  await expect.poll(() => typeof releaseSchoolAWrite).toBe('function');

  async function confirmSchoolChange() {
    const scopeConfirmation = page.waitForEvent('dialog').then(async dialog => {
      const message = dialog.message();
      await dialog.accept();
      return message;
    });
    await page.evaluate(() => {
      const next = new URL(window.location.href);
      next.searchParams.set('school', 'school-b');
      window.history.pushState({}, '', next.toString());
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(await scopeConfirmation).toBe(messages.page.common.leaveUnsaved);
  }
  await confirmSchoolChange();
  await expect.poll(() => policyReads.includes('school-b')).toBe(true);
  releaseSchoolAWrite();
  releaseSchoolAWrite = undefined;
  await expect(card).toBeVisible();
  await expect(page.getByText(messages.page.errors.unauthenticated, { exact: true })).toHaveCount(0);

  // 3. Delayed 200 from school A MUST NOT overwrite school B's unsaved 13-min draft or show a false save banner.
  writeOutcome = '200';
  await page.evaluate(() => {
    const next = new URL(window.location.href);
    next.searchParams.set('school', 'school-a');
    window.history.pushState({}, '', next.toString());
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(input).toHaveValue('5');
  await input.fill('11');
  await input.blur();
  await page.getByTestId('policy-save-reviews.edit_withdraw_window_seconds').click();
  await page.getByTestId('policy-reason-input').fill('School A delayed 200 isolation check');
  await page.locator('.ant-modal-content:visible').last()
    .getByRole('button', { name: messages.policyCenter.diffModal.confirm, exact: true })
    .click();
  await expect.poll(() => typeof releaseSchoolAWrite).toBe('function');

  await page.locator('.ant-modal-content:visible').last().locator('.ant-modal-close').click();
  await confirmSchoolChange();
  await expect(input).toHaveValue('7');
  await input.fill('13');
  await input.blur();
  releaseSchoolAWrite();
  releaseSchoolAWrite = undefined;
  await expect(input).toHaveValue('13');
  await expect(page.getByTestId('policy-save-success')).toHaveCount(0);
});

test('policy search links to the authorized specialist page and preserves the selected school', async ({ page }, info) => {
  await schoolSession(page);
  const messages = readAll(info.project.metadata.locale);
  await page.route('**/api/v1/platform/admin/policies**', route => route.fulfill({ json: [] }));
  await page.goto(`${base}/system/policies?school=school&lang=${info.project.metadata.locale}`);
  const search = page.getByPlaceholder(messages.policyCenter.searchPlaceholder);
  await search.fill(messages.navigation.sessions);
  const destinations = page.getByTestId('policy-settings-links');
  const link = destinations.getByRole('link', { name: messages.navigation.sessions, exact: true });
  await expect(link).toHaveAttribute('href', /\/system\/sessions\?school=school/);
  await search.fill('no-such-setting-at-all');
  await expect(destinations.getByRole('link')).toHaveCount(0);
});
