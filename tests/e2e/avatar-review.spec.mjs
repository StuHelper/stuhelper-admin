import { Buffer } from 'node:buffer';
import { readFileSync } from 'node:fs';

import { schoolSession } from '../school-session-fixture.mjs';
import { expect, test } from '../session-fixture.mjs';

const base = `http://127.0.0.1:${process.env.STUHELPER_PREVIEW_PORT ?? 18_786}`;
const collection = '/api/v1/media/review/profile-avatars';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAarVyFEAAAAASUVORK5CYII=', 'base64');
const first = '00000000-0000-4000-8000-000000000017';
const second = '00000000-0000-4000-8000-000000000018';

function labels(locale) {
  return JSON.parse(readFileSync(new URL(`../../src/locales/${locale}.json`, import.meta.url))).page;
}

async function setUp(page, enabled) {
  await schoolSession(page);
  await page.route('**/api/v1/admin/legal/documents?**', route =>
    route.fulfill({ status: 403, json: { code: 'permission_denied' } }));
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: {
    api_version: 1,
    capabilities: enabled ? ['moderation.tasks', 'media.avatar-review'] : ['moderation.tasks'],
  } }));
  await page.route('**/api/v1/moderation/tasks/page?**', route => route.fulfill({ json: { items: [], next_cursor: '' } }));
  await page.route('**/api/v1/moderation/tasks/summary?**', route => route.fulfill({ json: { counts: [] } }));
}

function version(id, approved) {
  return {
    id,
    file_id: '00000000-0000-4000-8000-000000000003',
    upload_id: '',
    filename: 'avatar.png',
    content_type: 'image/png',
    size: image.length,
    uploaded_bytes: image.length,
    sha256: 'a'.repeat(64),
    number: 1,
    revision: 2,
    state: approved ? 'ready' : 'rejected',
    approved,
    upload_expires_at: '2026-12-05T01:00:00Z',
    retain_until: '2026-12-05T01:00:00Z',
    cleanup_complete: false,
    error_code: approved ? '' : 'media_rejected_policy_violation',
    ...(approved ? {} : { rejection_reason: 'policy_violation' }),
  };
}

test('avatar review is a workbench category and applies scoped review decisions', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const text = labels(locale);
  await setUp(page, true);
  const pending = [first, second];
  const fills = [];
  const previews = [];
  const writes = [];
  await page.route(`**${collection}?**`, route => {
    const { searchParams } = new URL(route.request().url());
    const limit = Number(searchParams.get('limit'));
    fills.push(limit);
    return route.fulfill({ json: {
      items: pending.slice(0, limit).map(id => ({
        id, content_type: 'image/png', size: image.length, created_at: '2026-12-05T00:00:00Z',
      })),
    } });
  });
  await page.route('**/api/v1/media/versions/*/review-content', route => {
    previews.push(new URL(route.request().url()).pathname.split('/').at(-2));
    return route.fulfill({ body: image, contentType: 'application/octet-stream' });
  });
  await page.route(/\/api\/v1\/media\/versions\/[^/]+\/(approval|rejection)$/, async route => {
    const request = route.request();
    const [action, id] = new URL(request.url()).pathname.split('/').toReversed();
    writes.push({ action, id, key: request.headers()['idempotency-key'], body: request.postDataJSON() ?? null });
    if (writes.length === 1) return route.fulfill({ status: 503, json: { code: 'unavailable' } });
    pending.splice(pending.indexOf(id), 1);
    return route.fulfill({ json: version(id, action === 'approval') });
  });

  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  const category = page.getByRole('tab', { name: text.avatarReview.title });
  await expect(category).toBeVisible();
  await expect(page.getByRole('heading', { name: text.moderation.queueTitle })).toBeVisible();
  expect(fills).toEqual([1]);
  expect(previews).toEqual([]);
  await category.click();
  const queue = page.getByTestId('avatar-review-queue');
  await expect(queue.getByRole('button', { name: text.avatarReview.inspect })).toHaveCount(2);

  await queue.getByRole('button', { name: text.avatarReview.inspect }).first().click();
  const dialog = page.getByRole('dialog', { name: text.avatarReview.preview });
  await expect(dialog.getByRole('img', { name: text.avatarReview.preview })).toBeVisible();
  await dialog.getByRole('button', { name: text.avatarReview.approve }).click();
  await dialog.getByRole('button', { name: text.common.retryOriginal }).click();
  await expect(queue.getByRole('button', { name: text.avatarReview.inspect })).toHaveCount(1);
  expect(writes[0]).toEqual(writes[1]);
  expect(writes[0].key).toBeTruthy();
  expect(writes[0].id).toBe(first);

  await queue.getByRole('button', { name: text.avatarReview.inspect }).click();
  await expect(dialog.getByRole('img', { name: text.avatarReview.preview })).toBeVisible();
  const reason = dialog.getByRole('combobox', { name: text.avatarReview.reason });
  await reason.press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(text.avatarReview.reasons.policy_violation, { exact: true }).click();
  await dialog.getByRole('button', { name: text.avatarReview.reject }).click();
  await expect(queue.getByText(text.avatarReview.empty)).toBeVisible();
  expect(writes[2]).toMatchObject({ id: second, action: 'rejection', body: { reason: 'policy_violation' } });
  expect(writes[2].key).not.toBe(writes[0].key);
  expect(previews).toEqual([first, second]);
  await expect(page.locator('html')).toHaveAttribute('dir', locale === 'ar-EG' ? 'rtl' : 'ltr');
});

test('avatar review category is hidden without permission and makes no reads without capability', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const text = labels(locale);
  await setUp(page, false);
  let mediaCalls = 0;
  await page.route(`**${collection}?**`, route => {
    mediaCalls++;
    return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
  });
  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  await expect(page.getByRole('heading', { name: text.moderation.queueTitle })).toBeVisible();
  await expect(page.getByRole('tab', { name: text.avatarReview.title })).toHaveCount(0);
  expect(mediaCalls).toBe(0);

  await setUp(page, true);
  await page.reload();
  await expect.poll(() => mediaCalls).toBe(1);
  await expect(page.getByRole('tab', { name: text.avatarReview.title })).toHaveCount(0);
});

test('review and screening access falls back to the authorized APIs if capability discovery fails', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const text = labels(locale);
  await setUp(page, true);
  await page.route('**/api/v1/system/capabilities', route =>
    route.fulfill({ status: 503, json: { code: 'unavailable' } }));
  await page.route(`**${collection}?**`, route =>
    route.fulfill({ json: { items: [] } }));
  let nicknameLookups = 0;
  await page.route('**/api/v1/profiles/admin/nickname-reviews?**', route => {
    nicknameLookups++;
    return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
  });
  await page.route('**/api/v1/profiles/admin/screening', route => route.fulfill({ json: {
    revision: 1,
    avatar: { enabled: true, local_rule: 'refer' },
    nickname: { enabled: false, local_rule: 'refer' },
  } }));

  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  await expect(page.getByRole('tab', { name: text.avatarReview.title })).toBeVisible();
  await expect(page.getByRole('button', { name: text.profileScreening.title })).toBeVisible();
  await expect.poll(() => nicknameLookups).toBe(1);
  await expect(page.getByRole('tab', { name: text.nicknameReview.title })).toHaveCount(0);
});

test('a forbidden avatar decision removes the preview and pending queue immediately', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const text = labels(locale);
  await setUp(page, true);
  await page.route(`**${collection}?**`, route => route.fulfill({ json: { items: [
    { id: first, content_type: 'image/png', size: image.length, created_at: '2026-12-05T00:00:00Z' },
  ] } }));
  await page.route('**/api/v1/media/versions/*/review-content', route =>
    route.fulfill({ body: image, contentType: 'application/octet-stream' }));
  await page.route('**/api/v1/media/versions/*/approval', route =>
    route.fulfill({ status: 403, json: { code: 'permission_denied' } }));

  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  const category = page.getByRole('tab', { name: text.avatarReview.title });
  await category.click();
  const queue = page.getByTestId('avatar-review-queue');
  await queue.getByRole('button', { name: text.avatarReview.inspect }).click();
  const dialog = page.getByRole('dialog', { name: text.avatarReview.preview });
  const preview = dialog.getByRole('img', { name: text.avatarReview.preview });
  await expect(preview).toBeVisible();
  const previewUrl = await preview.getAttribute('src');
  expect(previewUrl).toMatch(/^blob:/);
  const rejected = page.waitForResponse(response => response.url().endsWith(`/${first}/approval`) && response.status() === 403);
  await dialog.getByRole('button', { name: text.avatarReview.approve }).click();
  await rejected;
  await expect(preview).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await expect(queue).toHaveCount(0);
  await expect(category).toHaveCount(0);
  expect(await page.evaluate(url => fetch(url).then(() => true, () => false), previewUrl)).toBe(false);
});

test('workbench separates screening settings and sent-for-review nicknames by permission', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const text = labels(locale);
  await setUp(page, true);
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: {
    api_version: 1, capabilities: ['moderation.tasks', 'profiles.screening-config', 'profiles.nickname-review'],
  } }));
  let canConfigure = false;
  let canReview = false;
  let settings = {
    revision: 8,
    avatar: { enabled: false, local_rule: 'refer' },
    nickname: { enabled: false, local_rule: 'refer' },
  };
  const configurationWrites = [];
  let queue = [
    { id: first, profile_id: first, nickname: 'Older candidate', submitted_at: '2026-12-05T00:00:00Z' },
    { id: second, profile_id: second, nickname: 'Current candidate', submitted_at: '2026-12-05T01:00:00Z' },
  ];
  const decisions = [];
  await page.route('**/api/v1/profiles/admin/screening', route => {
    if (!canConfigure) return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
    const request = route.request();
    if (request.method() === 'PUT') {
      configurationWrites.push({ key: request.headers()['idempotency-key'], input: request.postDataJSON() });
      settings = { ...configurationWrites.at(-1).input, revision: settings.revision + 1 };
    }
    return route.fulfill({ json: settings });
  });
  await page.route('**/api/v1/profiles/admin/nickname-reviews?**', route => {
    if (!canReview) return route.fulfill({ status: 403, json: { code: 'permission_denied' } });
    const limit = Number(new URL(route.request().url()).searchParams.get('limit'));
    return route.fulfill({ json: { items: queue.slice(0, limit) } });
  });
  await page.route('**/api/v1/profiles/admin/nickname-reviews/*/decisions', route => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split('/').at(-2);
    const { decision } = request.postDataJSON();
    decisions.push({ id, decision, key: request.headers()['idempotency-key'] });
    queue = queue.filter(item => item.id !== id);
    if (id === first) return route.fulfill({ status: 409, json: { code: 'conflict' } });
    return route.fulfill({ json: { id, decision } });
  });

  const configuration = page.getByRole('button', { name: text.profileScreening.title });
  const nicknames = page.getByRole('tab', { name: text.nicknameReview.title });
  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  await expect(page.getByRole('heading', { name: text.moderation.queueTitle })).toBeVisible();
  await expect(configuration).toHaveCount(0);
  await expect(nicknames).toHaveCount(0);

  canConfigure = true;
  await page.reload();
  await expect(configuration).toBeVisible();
  await expect(nicknames).toHaveCount(0);
  await configuration.click();
  const dialog = page.getByRole('dialog', { name: text.profileScreening.title });
  const avatarConfig = dialog.getByTestId('screening-avatar');
  const nicknameConfig = dialog.getByTestId('screening-nickname');
  await expect(avatarConfig.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await expect(nicknameConfig.getByRole('switch')).toHaveAttribute('aria-checked', 'false');
  await expect(dialog.getByRole('button', { name: text.common.save })).toBeDisabled();
  await nicknameConfig.getByRole('switch').click();
  await nicknameConfig.getByRole('combobox', { name: text.profileScreening.rule }).press('ArrowDown');
  await page.locator('.ant-select-dropdown:visible').getByText(text.profileScreening.rules.reject, { exact: true }).click();
  await dialog.getByRole('button', { name: text.common.save }).click();
  await expect(dialog.getByText(text.profileScreening.saved)).toBeVisible();
  expect(configurationWrites).toHaveLength(1);
  expect(configurationWrites[0].key).toBeTruthy();
  expect(configurationWrites[0].input).toEqual({
    revision: 8,
    avatar: { enabled: false, local_rule: 'refer' },
    nickname: { enabled: true, local_rule: 'reject' },
  });
  await page.keyboard.press('Escape');

  canConfigure = false;
  canReview = true;
  await page.reload();
  await nicknames.click();
  await expect(configuration).toHaveCount(0);
  const list = page.getByTestId('nickname-review-queue');
  await expect(list.getByText('Older candidate', { exact: true })).toBeVisible();
  await list.getByRole('button', { name: text.nicknameReview.approve }).first().click();
  await expect(list.getByText(text.nicknameReview.stale)).toBeVisible();
  await expect(list.getByText('Older candidate', { exact: true })).toHaveCount(0);
  await list.getByRole('button', { name: text.nicknameReview.reject }).click();
  await expect(list.getByText(text.nicknameReview.empty)).toBeVisible();
  expect(decisions).toMatchObject([{ id: first, decision: 'approve' }, { id: second, decision: 'reject' }]);
  expect(decisions[0].key).toBeTruthy();
  expect(decisions[1].key).not.toBe(decisions[0].key);
});

test('specialist reviewers use the same workbench without requesting academic moderation', async ({ page }, info) => {
  const locale = info.project.metadata.locale;
  const text = labels(locale);
  await schoolSession(page, 'school', false);
  await page.route('**/api/v1/session/admin/navigation', route =>
    route.fulfill({ json: { all: false, paths: ['/moderation/queue'] } }));
  await page.route('**/api/v1/admin/legal/documents?**', route =>
    route.fulfill({ status: 403, json: { code: 'permission_denied' } }));
  const academicCalls = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/v1/moderation/') || pathname.startsWith('/api/v1/catalog/') || pathname === '/api/v1/admin/school-options') {
      academicCalls.push(request.url());
    }
  });
  let capabilities = ['media.avatar-review'];
  let mediaCalls = 0;
  let nicknameCalls = 0;
  await page.route('**/api/v1/system/capabilities', route => route.fulfill({ json: { api_version: 1, capabilities } }));
  await page.route(`**${collection}?**`, route => {
    mediaCalls++;
    return route.fulfill({ json: { items: [] } });
  });
  await page.route('**/api/v1/profiles/admin/nickname-reviews?**', route => {
    nicknameCalls++;
    return route.fulfill({ json: { items: [] } });
  });

  await page.goto(`${base}/moderation/queue?lang=${locale}`);
  await expect(page.getByRole('heading', { name: text.moderation.queueTitle })).toBeVisible();
  if (info.project.name.startsWith('desktop-')) {
    await expect(page.getByRole('menuitem', { name: text.menu.moderationQueue })).toBeVisible();
  }
  await expect(page.getByRole('tab', { name: text.avatarReview.title })).toBeVisible();
  await expect(page.getByTestId('avatar-review-queue').getByText(text.avatarReview.empty)).toBeVisible();
  await expect(page.getByRole('tab', { name: text.avatarReview.contentCategory })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: text.nicknameReview.title })).toHaveCount(0);
  expect(mediaCalls).toBe(2);
  expect(nicknameCalls).toBe(0);

  capabilities = ['profiles.nickname-review'];
  await page.reload();
  await expect(page.getByRole('tab', { name: text.nicknameReview.title })).toBeVisible();
  await expect(page.getByTestId('nickname-review-queue').getByText(text.nicknameReview.empty)).toBeVisible();
  await expect(page.getByRole('tab', { name: text.avatarReview.contentCategory })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: text.avatarReview.title })).toHaveCount(0);
  await expect(page.getByRole('button', { name: text.profileScreening.title })).toHaveCount(0);
  expect(mediaCalls).toBe(2);
  expect(nicknameCalls).toBe(2);
  expect(academicCalls).toEqual([]);
});
