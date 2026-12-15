import { Buffer } from 'node:buffer';
import fs from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { answerConfirmation, expect, test } from '../session-fixture.mjs';
import { fixture, queueSummary, routes } from './resource-fixture.mjs';

const catalogue = (info) =>
  JSON.parse(fs.readFileSync(`src/locales/${info.project.metadata.locale}.json`, 'utf8')).page;
const base = process.env.STUHELPER_ADMIN_BROWSER_ORIGIN ?? 'http://127.0.0.1:18786';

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

async function scrollIntoViewport(button) {
  // Expanding the history panel can move the button after the drawer first scrolls.
  await expect(async () => {
    await button.scrollIntoViewIfNeeded();
    await expect(button).toBeInViewport({ timeout: 350 });
  }).toPass({ timeout: 5000 });
}

function samplePdf() {
  const stream = '0 0 0 rg\n20 20 100 80 re f\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 180 160] /Resources <<>> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let body = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = body.length;
    body += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  body += offsets.map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  return Buffer.from(`${body}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
}

const closeLabels = {
  'ar-EG': 'إغلاق',
  'en-US': 'Close',
  'es-ES': 'Cerrar',
  'fr-FR': 'Fermer',
  'ja-JP': '閉じる',
  'ko-KR': '닫기',
  'ru-RU': 'Закрыть',
  'zh-CN': '关闭',
};

function contrast(locator) {
  return locator.evaluate(async (element) => {
    const ancestors = [];
    for (let node = element; node; node = node.parentElement) ancestors.unshift(node);
    // Wait for the link and its surrounding table colors to settle.
    await Promise.allSettled(ancestors.flatMap((node) =>
      node.getAnimations().map((animation) => animation.finished),
    ));
    const rgba = (color) => color.match(/[\d.]+/g).map(Number);
    const over = ([r, g, b, alpha = 1], background) =>
      [r, g, b].map((channel, i) => channel * alpha + background[i] * (1 - alpha));
    let background = [255, 255, 255];
    for (const node of ancestors) {
      background = over(rgba(getComputedStyle(node).backgroundColor), background);
    }
    const foreground = over(rgba(getComputedStyle(element).color), background);
    function luminance(rgb) {
      const [r, g, b] = rgb.map((value) => {
        const channel = value / 255;
        return channel <= 0.040_45
          ? channel / 12.92
          : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const levels = [luminance(foreground), luminance(background)];
    return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
  });
}

test('the dark resource review action has readable default, focus and hover text', async ({ page }, info) => {
  await schoolSession(page);
  await routes(page, fixture());
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(base + '/resources/reviews?lang=' + info.project.metadata.locale);
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  const handle = page.getByRole('button', { name: catalogue(info).common.open, exact: true });
  const normal = await contrast(handle);
  expect(normal).toBeGreaterThanOrEqual(4.5);
  await handle.focus();
  await expect(handle).toBeFocused();
  const focused = await contrast(handle);
  expect(focused).toBeGreaterThanOrEqual(4.5);
  await handle.hover();
  const hovered = await contrast(handle);
  expect(hovered).toBeGreaterThanOrEqual(4.5);
  await info.attach('dark link contrast', {
    body: JSON.stringify({ normal, focused, hovered }),
    contentType: 'application/json',
  });
});

test('the light pending tag meets contrast in the resource and moderation queues', async ({ page }, info) => {
  await schoolSession(page);
  const s = fixture();
  await routes(page, s);
  await page.emulateMedia({ colorScheme: 'light' });
  const lang = info.project.metadata.locale;
  const pending = page.getByRole('table').getByText(catalogue(info).moderation.taskState.waiting, { exact: true });
  await page.goto(base + '/resources/reviews?lang=' + lang);
  await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);
  const resources = await contrast(pending);
  expect(resources).toBeGreaterThanOrEqual(4.5);

  s.task = { ...s.task, content_kind: 'course' };
  await page.goto(base + '/moderation/queue?lang=' + lang);
  const moderation = await contrast(pending);
  expect(moderation).toBeGreaterThanOrEqual(4.5);
  await info.attach('light tag contrast', {
    body: JSON.stringify({ resources, moderation }),
    contentType: 'application/json',
  });
});

test('the resource review drawer close button uses the interface language', async ({ page }, info) => {
  await schoolSession(page);
  await routes(page, fixture());
  const lang = info.project.metadata.locale;
  await page.goto(base + '/resources/reviews?lang=' + lang);
  const handle = page.getByRole('button', { name: catalogue(info).common.open, exact: true });
  await handle.click();
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  const close = drawer.getByRole('button', { name: closeLabels[lang], exact: true });
  await expect(close).toBeVisible();
  await close.click();
  await expect(drawer).toBeHidden();
  await expect(handle).toBeFocused();
});

test('Escape closes the expanded review select before the drawer', async ({ page }, info) => {
  await schoolSession(page);
  await routes(page, fixture());
  await page.goto(`${base}/resources/reviews?lang=${info.project.metadata.locale}`);
  const trigger = page.getByRole('button', { name: catalogue(info).common.open, exact: true });
  await trigger.click();
  const drawer = page.locator('.ant-drawer-open');
  const action = drawer.locator('#reviewview-field-2');
  await action.press('ArrowDown');
  await expect(action).toHaveAttribute('aria-expanded', 'true');
  await action.press('Escape');
  await expect(action).toHaveAttribute('aria-expanded', 'false');
  await expect(action).toBeFocused();
  await expect(page.locator('.ant-modal-confirm')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
});

test('resource review focuses the rejection action and waits for confirmation before moving', async ({ page }, info) => {
  const { common, moderation } = catalogue(info);
  const state = fixture();
  const next = { ...state.task, id: 'next-task' };
  await schoolSession(page);
  await routes(page, state);
  await page.route('**/moderation/tasks/page?**', route =>
    route.fulfill({ json: { items: [state.task, next], next_cursor: '' } }));
  await page.route('**/moderation/tasks/next-task', route => route.fulfill({ json: next }));
  await page.goto(`${base}/resources/reviews?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: common.open, exact: true }).first().click();
  const drawer = page.locator('.ant-drawer-open');
  await drawer.press('r');
  await expect(drawer.locator('#reviewview-field-2')).toBeFocused();
  const move = drawer.getByRole('button', { name: moderation.next, exact: true });
  await move.click();
  await answerConfirmation(page, common.cancel, common.leaveUnsaved);
  await expect(page).toHaveURL(url => url.searchParams.get('selected') === state.task.id);
  await move.click();
  await answerConfirmation(page, common.confirm, common.leaveUnsaved);
  await expect(page).toHaveURL(url => url.searchParams.get('selected') === next.id);
});

test('resource review renders a PDF page, warns above 15 MiB, applies a decision and advances across tasks', async ({
  page,
}, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  const s = fixture();
  const nextTask = {
    ...s.task,
    id: 'task-page-2',
    submission: {
      ...s.task.submission,
      object_id: 'resource:version-large',
    },
  };
  let decidedFirst = false;
  let deliverFile;
  const delayedFile = new Promise(resolve => { deliverFile = resolve; });
  let previewRequests = 0;
  await routes(page, s);
  await page.route('**/api/v1/moderation/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/summary')) {
      return route.fallback();
    }
    if (req.method() === 'POST') {
      const body = req.postDataJSON();
      decidedFirst = true;
      return route.fulfill({
        json: {
          ...s.task,
          revision: 2,
          state: 'decided',
          decision: { ...body.decision, id: 'resource-decision', reason: body.decision.action },
        },
      });
    }
    if (url.pathname === '/api/v1/moderation/tasks/page') {
      return route.fulfill({ json: { items: decidedFirst ? [nextTask] : [s.task], next_cursor: '' } });
    }
    if (url.pathname.endsWith('/task-page-2')) {
      return route.fulfill({ json: nextTask });
    }
    return route.fulfill({ json: s.task });
  });
  await page.route('**/api/v1/resources/review/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/file')) {
      previewRequests += 1;
      await delayedFile;
      const preview = url.searchParams.get('preview') === '1';
      return route.fulfill({ body: samplePdf(), headers: {
        'content-type': preview ? 'application/pdf' : 'application/octet-stream',
        'content-disposition': 'attachment; filename="lecture-notes.pdf"',
        'x-content-type-options': 'nosniff',
      } });
    }
    const large = url.pathname.includes('version-large');
    const pdfFile = {
      ...s.file,
      filename: large ? 'huge-pack.pdf' : 'lecture-notes.pdf',
      content_type: 'application/pdf',
      size: large ? 16 * 1024 * 1024 : 2048,
    };
    return route.fulfill({
      json: {
        ...s.resource,
        current: undefined,
        proposal: {
          ...s.version,
          id: large ? 'version-large' : 'version',
          metadata: {
            ...s.metadata,
            title: large ? 'Oversized PDF' : 'Sandboxed PDF',
          },
          file: pdfFile,
          state: 'pending',
        },
        download_allowed: false,
      },
    });
  });

  await page.goto(`${base}/resources/reviews?lang=${info.project.metadata.locale}`);
  const handle = page.getByRole('button', { name: all.common.open, exact: true });
  await handle.focus();
  await page.keyboard.press('Enter');
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  await expect(drawer.getByText('Sandboxed PDF', { exact: true })).toBeVisible();

  const showPreview = drawer.getByRole('button', { name: all.resources.previewFile, exact: true });
  const pendingPreviewNode = await showPreview.elementHandle();
  await showPreview.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => previewRequests).toBe(1);
  await expect.poll(() => pendingPreviewNode.evaluate((node) => ({
    focused: document.activeElement === node,
    nativeDisabled: node.disabled,
    ariaDisabled: node.getAttribute('aria-disabled'),
  }))).toEqual({ focused: true, nativeDisabled: false, ariaDisabled: 'true' });
  await page.keyboard.press('Enter');
  expect(previewRequests).toBe(1);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(handle).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(drawer.getByText('Sandboxed PDF', { exact: true })).toBeVisible();
  deliverFile();
  await expect(drawer.getByRole('button', { name: all.resources.previewFile, exact: true })).not.toHaveClass(/ant-btn-loading/);
  await expect(drawer.locator('canvas')).toHaveCount(0);
  const previewNode = await showPreview.elementHandle();
  await showPreview.focus();
  await page.keyboard.press('Enter');
  const canvas = drawer.getByRole('img', { name: 'lecture-notes.pdf', exact: true });
  await expect(canvas).toBeVisible();
  const hidePreview = drawer.getByRole('button', { name: all.resources.hidePreview, exact: true });
  await expect(hidePreview).toBeFocused();
  expect(await previewNode.evaluate((node) => document.activeElement === node)).toBe(true);
  await expect.poll(() => canvas.evaluate((surface) => {
    const context = surface.getContext('2d');
    const inside = context.getImageData(surface.width * 0.4, surface.height * 0.6, 1, 1).data;
    const outside = context.getImageData(surface.width * 0.9, surface.height * 0.1, 1, 1).data;
    return { inside: [...inside], outside: [...outside] };
  })).toEqual({ inside: [0, 0, 0, 255], outside: [255, 255, 255, 255] });
  await page.keyboard.press('Enter');
  await expect(canvas).toHaveCount(0);
  await expect(showPreview).toBeFocused();
  expect(await previewNode.evaluate((node) => document.activeElement === node)).toBe(true);

  await expect(drawer.getByLabel(all.common.reason, { exact: true })).toHaveCount(0);

  await drawer
    .getByRole('button', { name: all.moderation.applyDecision, exact: true })
    .click();
  await expect(drawer.getByText('Oversized PDF', { exact: true })).toBeVisible();
  await expect(
    drawer.getByText(all.resources.previewTooLarge, { exact: true }),
  ).toBeVisible();
  await fits(page, info);
  await drawer.getByRole('button', { name: closeLabels[info.project.metadata.locale], exact: true }).focus();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page.locator('#reviewview-field-1')).toBeFocused();
});

test('moderation decision panel shows target course and term, highlights proposed edits and appends older versions', async ({
  page,
}, info) => {
  await schoolSession(page);
  const all = catalogue(info);
  const entry = {
    id: 'EnTrY0000001',
    root_id: 'EnTrY0000001',
    school_id: 'school',
    input: {
      kind: 'course',
      target_id: 'course-cs101',
      term_id: 'term-2026f',
      teacher_ids: ['teacher-1'],
      title: 'Initial thoughts',
      body: 'Pace is fast and homework is heavy.',
      ratings: [4, 4, 3, 4, 5],
      signed: false,
    },
    author_handle: 'student-handle',
    anonymous: true,
    state: 'published',
    revision: 25,
    created_at: '2026-10-01T00:00:00Z',
    published_at: '2026-10-01T00:00:00Z',
    featured: false,
  };
  const editTask = {
    id: 'mod-edit-1',
    school_id: 'school',
    content_kind: 'review',
    submission: {
      object_id: 'EnTrY0000001',
      kind: 'edit_request',
      reason: 'Update after midterm',
      proposed_body: 'Pace is balanced and homework is manageable.',
      evidence: [],
    },
    object_revision: 25,
    revision: 1,
    state: 'waiting',
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-01T00:00:00Z',
  };

  await page.route('**/api/v1/catalog/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/lookup')) {
      return route.fulfill({
        json: {
          items: [
            {
              id: 'course-cs101',
              kind: 'course',
              school_id: 'school',
              code: 'CS101',
              name: 'Operating Systems',
              credits: 4,
              aliases: [],
              revision: 1,
              updated_at: '2026-09-01T00:00:00Z',
            },
            {
              id: 'term-2026f',
              kind: 'term',
              school_id: 'school',
              name: '2026 Autumn',
              credits: null,
              aliases: [],
              revision: 1,
              updated_at: '2026-09-01T00:00:00Z',
            },
          ],
          missing_ids: [],
        },
      });
    }
    const kind = url.searchParams.get('kind');
    return route.fulfill({
      json: {
        items: [
          {
            id: kind === 'school' ? 'school' : 'teacher-1',
            kind: kind || 'teacher',
            school_id: 'school',
            name: kind === 'school' ? 'Demo University' : 'Prof. Chen',
            credits: null,
            aliases: [],
            revision: 1,
            updated_at: '2026-09-01T00:00:00Z',
          },
        ],
        next: '',
      },
    });
  });

  await page.route('**/api/v1/moderation/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/summary')) {
      return route.fulfill({ json: queueSummary({ waiting: 1 }) });
    }
    if (url.pathname === '/api/v1/moderation/tasks/page') return route.fulfill({ json: { items: [editTask], next_cursor: '' } });
    if (url.pathname === '/api/v1/moderation/tasks') return route.fulfill({ json: [editTask] });
    return route.fulfill({ json: editTask });
  });

  await page.route('**/api/v1/reviews/admin/entries/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/history')) {
      const before = Number(url.searchParams.get('before') || 26);
      const count = before === 26 ? 20 : 2;
      const items = Array.from({ length: count }, (_, idx) => ({
        ...entry,
        revision: before - 1 - idx,
        input: { ...entry.input, body: `Revision body #${before - 1 - idx}` },
        change_origin: 'author',
      }));
      return route.fulfill({ json: items });
    }
    return route.fulfill({ json: entry });
  });

  await page.goto(`${base}/moderation/queue?lang=${info.project.metadata.locale}`);
  await page.getByRole('button', { name: all.common.open, exact: true }).click();
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  await expect(drawer.getByText('Operating Systems (CS101)', { exact: true })).toBeVisible();
  await expect(drawer.getByText('2026 Autumn', { exact: true })).toBeVisible();
  await expect(drawer.locator('del').first()).toContainText('fast');
  await expect(drawer.locator('ins').first()).toContainText('balanced');

  await drawer.getByText(all.moderation.versions, { exact: true }).click();
  await expect(drawer.locator('article').last()).toContainText('Revision body #6');
  await expect(drawer.locator('article').last().locator('del, ins')).toHaveCount(0);
  await drawer
    .getByRole('button', { name: all.moderation.showPlain, exact: true })
    .first().click();
  await expect(drawer.locator('del')).toHaveCount(0);
  await expect(drawer.getByText('Revision body #25', { exact: true })).toBeVisible();

  const olderBtn = drawer.getByRole('button', {
    name: all.moderation.olderVersions,
    exact: true,
  });
  await scrollIntoViewport(olderBtn);
  await Promise.all([
    page.waitForResponse((response) => {
      const url = new URL(response.url());
      return (
        url.pathname === '/api/v1/reviews/admin/entries/EnTrY0000001/history' &&
        url.searchParams.get('before') === '6' &&
        response.ok()
      );
    }),
    olderBtn.click(),
  ]);
  // Both newest (#25) and appended older (#4) revisions remain on screen.
  await expect(drawer.getByText('Revision body #25', { exact: true })).toBeVisible();
  await expect(drawer.getByText('Revision body #4', { exact: true })).toBeVisible();
  const latestBtn = drawer.getByRole('button', {
    name: all.moderation.latestVersions,
    exact: true,
  });
  await scrollIntoViewport(latestBtn);
  await latestBtn.click();
  await expect(drawer.getByText('Revision body #4', { exact: true })).toHaveCount(0);
  await fits(page, info);
});

test('student verification filters by status in page state, previews materials, requests supplements and advances continuously', async ({
  page,
}, info) => {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?**', route => route.fulfill({ status: 403, json: { code: 'forbidden' } }));
  const all = catalogue(info);
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
    'base64',
  );
  const school = {
    id: 'school',
    name: 'Demo University',
    enabled: true,
    methods: ['manual_material_review'],
    notice_version: 'v1',
    opening_date: '2026-09-01',
    newcomer_days: 30,
    email_domain: 'demo.edu',
    material_types: ['student_card'],
    revision: 1,
  };
  const appRow = (id, state) => ({
    id,
    school_id: 'school',
    method: 'manual_material_review',
    stage: 'bachelor',
    kind: 'student',
    state,
    revision: 1,
    created_at: '2026-11-01T00:00:00Z',
    updated_at: '2026-11-02T00:00:00Z',
    expires_at: '2026-12-01T00:00:00Z',
    credential_id: '',
    result_code: '',
  });
  const apps = [
    appRow('a1', 'pending_review'),
    appRow('a2', 'pending_review'),
    appRow('a3', 'pending_review'),
    appRow('a4', 'approved'),
  ];

  let failNextRead = true;
  const reviewed = [];
  const downloads = [];
  await page.route('**/api/v1/**verification/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const applicationId = path.split('/').at(-2);
    if (req.method() === 'GET') {
      if (path === '/api/v1/admin/verification/access') {
        return route.fulfill({ json: { allowed: true } });
      }
      if (path === '/api/v1/verification/schools') {
        return route.fulfill({ json: [school] });
      }
      if (path === '/api/v1/admin/verification/schools/school/applications') {
        return route.fulfill({ json: apps });
      }
      if (path.endsWith('/form')) {
        const isSecond = applicationId === 'a2';
        if (isSecond && failNextRead) {
          failNextRead = false;
          return route.fulfill({ status: 503, json: { code: 'unavailable' } });
        }
        return route.fulfill({
          json: {
            student_id: `2026000${applicationId.slice(1)}`,
            name: isSecond ? 'Bob' : 'Alice',
            department: 'CS',
            email: 'stu@demo.edu',
            material_type: 'student_card',
            material_ids: [`${applicationId}-m1`, `${applicationId}-m2`],
            revision: 1,
          },
        });
      }
      if (path.endsWith('/materials')) {
        return route.fulfill({
          json: [
            {
              id: `${applicationId}-m1`,
              application_id: applicationId,
              content_type: 'image/png',
              size: pixel.length,
              created_at: '2026-11-01T00:00:00Z',
            },
            { id: `${applicationId}-m2`, application_id: applicationId, content_type: 'application/pdf',
              size: 16 * 1024 * 1024, created_at: '2026-11-01T00:00:00Z' },
          ],
        });
      }
      if (/^\/api\/v1\/verification\/materials\/a[123]-m2$/.test(path)) {
        downloads.push(req.resourceType());
        return route.fulfill({ body: '%PDF-1.4 sample', contentType: 'application/pdf' });
      }
      if (/^\/api\/v1\/verification\/materials\/a[123]-m1$/.test(path)) {
        return route.fulfill({ body: pixel, contentType: 'image/png' });
      }
      return route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    if (req.method() !== 'POST' || !/^\/api\/v1\/admin\/verification\/applications\/a[123]\/review$/.test(path)) {
      return route.fulfill({ status: 404, json: { code: 'not_found' } });
    }
    reviewed.push({ applicationId, body: req.postDataJSON(), key: req.headers()['idempotency-key'] });
    return route.fulfill({ json: { ...appRow(applicationId, 'supplement_required'), revision: 2 } });
  });

  await page.goto(`${base}/verification?lang=${info.project.metadata.locale}`);
  const approved = page.getByRole('cell', { name: all.verification.states.approved, exact: true });
  await expect(approved).toHaveCount(1);
  await page
    .locator('.ant-form-item')
    .filter({ hasText: all.common.status })
    .locator('.ant-select-selector')
    .click();
  await page
    .locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')
    .getByTitle(all.verification.states.pending_review, { exact: true })
    .click();
  // Status filter syncs to URL query (?state=) without adding hash fragments.
  expect(new URL(page.url()).searchParams.get('state')).toBe('pending_review');
  expect(new URL(page.url()).hash).toBe('');
  await expect(approved).toHaveCount(0);

  await page
    .getByRole('button', { name: all.verification.review, exact: true })
    .first()
    .click();
  const drawer = page.locator('[data-testid="moderation-split-detail"], .ant-drawer-content:visible').first();
  await expect(drawer.getByText('20260001', { exact: true })).toBeVisible();
  const image = drawer.getByRole('img', { name: all.verification.material.replace('{index}', '1'), exact: true });
  await expect(image).toBeVisible();
  await expect(drawer.getByText(all.resources.previewTooLarge, { exact: true })).toBeVisible();
  expect(downloads).toEqual([]);
  const download = page.waitForEvent('download');
  await drawer.getByRole('button', { name: all.resources.downloadFile, exact: true }).click();
  await download;
  expect(downloads).toEqual(['fetch']);
  await drawer
    .getByRole('button', { name: all.resources.rotateRight, exact: true })
    .click();
  await expect(image).toHaveCSS('transform', 'matrix(0, 1, -1, 0, 0, 0)');
  await drawer.getByRole('button', { name: all.verification.supplement, exact: true }).click();
  // The first decision remains successful when the next application's read fails.
  await expect(drawer).not.toBeVisible();
  await expect(page.getByText(all.common.saved, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: all.verification.review, exact: true }).first().click();
  await expect(drawer.getByText('20260002', { exact: true })).toBeVisible();
  expect(reviewed).toEqual([{ applicationId: 'a1', body: { decision: 'supplement', revision: 1 }, key: expect.any(String) }]);
  expect(reviewed[0].key).toBeTruthy();
  await drawer.getByRole('button', { name: all.verification.supplement, exact: true }).click();
  await expect(drawer.getByText('20260003', { exact: true })).toBeVisible();
  expect(reviewed).toHaveLength(2);
  expect(reviewed[1]).toEqual({ applicationId: 'a2', body: { decision: 'supplement', revision: 1 }, key: expect.any(String) });
  expect(reviewed[1].key).toBeTruthy();
  expect(reviewed[1].key).not.toBe(reviewed[0].key);
  await fits(page, info);
});
