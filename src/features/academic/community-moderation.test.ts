// @vitest-environment happy-dom
import type { PropType, SetupContext } from 'vue';
import type { CommunityAdminEntry, Task } from './api';

import { createStandaloneApp } from '../../../tests/support/query-app';
import { h, nextTick, ref } from 'vue';

import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import arEG from '#/locales/ar-EG.json';
import enUS from '#/locales/en-US.json';
import esES from '#/locales/es-ES.json';
import frFR from '#/locales/fr-FR.json';
import jaJP from '#/locales/ja-JP.json';
import koKR from '#/locales/ko-KR.json';
import ruRU from '#/locales/ru-RU.json';
import zhCN from '#/locales/zh-CN.json';
import { normalizeCode } from '#/shared/api/errors';
import { Http } from '#/shared/api/http';
import { moderationSchemas } from '#/shared/api/schemas/moderation';
import { sessionSchemas } from '#/shared/api/schemas/session';
import { sessionFetch } from '#/shared/api/transport';
import { parseSchema } from '#/shared/api/validate';

import { AcademicAdminApi } from './api';
import CommunityModerationPanel from './CommunityModerationPanel.vue';

const confirm = vi.hoisted(() => vi.fn<(question: string) => Promise<boolean>>());
vi.mock('#/shared/composables/confirm', () => ({ useConfirm: () => confirm }));

interface SelectOption {
  disabled?: boolean;
  label: string;
  value: string;
}

const knownKeys = new Set<string>();
function collectKeys(obj: Record<string, unknown>, prefix = '') {
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      collectKeys(v as Record<string, unknown>, full);
    } else {
      knownKeys.add(full);
    }
  }
}
collectKeys(zhCN as unknown as Record<string, unknown>);

vi.mock('vue-i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-i18n')>();
  return {
    ...actual,
    useI18n: () => ({
      locale: ref('zh-CN'),
      t: (key: string) => key,
      te: (key: string) => knownKeys.has(key),
    }),
  };
});

vi.mock('ant-design-vue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ant-design-vue')>();
  return {
    ...actual,
    Select: {
      props: {
        disabled: { type: Boolean, default: false },
        id: { type: String, default: undefined },
        options: { type: Array as PropType<SelectOption[]>, required: true },
        value: { type: String, default: '' },
      },
      emits: ['update:value'],
      setup(
        props: { disabled: boolean; id?: string; options: SelectOption[]; value: string },
        { emit }: SetupContext<['update:value']>,
      ) {
        return () =>
          h(
            'select',
            {
              disabled: props.disabled,
              id: props.id,
              value: props.value,
              onChange: (event: Event) =>
                emit('update:value', (event.target as HTMLSelectElement).value),
            },
            [
              h('option', { value: '' }),
              ...props.options.map((item) =>
                h('option', { value: item.value, disabled: item.disabled }, item.label),
              ),
            ],
          );
      },
    },
  };
});

const server = setupServer();
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterAll(() => server.close());

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const clear of cleanup.splice(0)) clear();
  server.resetHandlers();
  vi.restoreAllMocks();
});

function mountPanel(taskId = 'task-1', schoolId = 'buaa') {
  const container = document.createElement('div');
  document.body.append(container);
  let exposed: {
    quickApprove: () => void;
    focusReject: () => void;
    togglePreviewZoom: () => void;
    retryImage: (refId: string) => void;
    hasUnverifiedImages: { value: boolean } | boolean;
  } | null = null;

  const decided = vi.fn();
  const pending = vi.fn();
  const Root = {
    setup() {
      return () =>
        h(CommunityModerationPanel, {
          ref: (inst: unknown) => {
            exposed = inst as typeof exposed;
          },
          schoolId,
          taskId,
          onDecided: decided,
          onPending: pending,
        });
    },
  };
  const app = createStandaloneApp(Root);
  app.mount(container);
  cleanup.push(() => {
    app.unmount();
    container.remove();
  });

  return {
    container,
    decided,
    pending,
    getExposed: () => exposed,
  };
}

function dispatchImageDecode(container: HTMLElement, refId: string, outcome: 'load' | 'error' = 'load') {
  const img = container.querySelector<HTMLImageElement>(`img[data-ref-id="${refId}"]`);
  if (!img) throw new Error(`Image element missing for ${refId}`);
  img.dispatchEvent(new Event(outcome));
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    content_kind: 'community_post',
    created_at: '2026-12-12T00:00:00Z',
    id: 'task-1',
    object_revision: 1,
    revision: 2,
    school_id: 'buaa',
    state: 'waiting',
    submission: {
      evidence: [],
      kind: 'review',
      object_id: 'community:post-1',
      reason: 'content_review',
    },
    updated_at: '2026-12-12T00:00:00Z',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<CommunityAdminEntry> = {}): CommunityAdminEntry {
  return {
    id: 'post-1',
    kind: 'community_post',
    school_id: 'buaa',
    state: 'pending_review',
    revision: 3,
    anonymous: false,
    author: {
      anonymous: false,
      display_name: 'Student A',
      is_viewer: false,
    },
    zone: 'square',
    channel: 'campus',
    title: 'Hello',
    body: 'Body text',
    images: ['img-1', 'img-2'],
    created_at: '2026-12-12T00:00:00Z',
    updated_at: '2026-12-12T00:00:00Z',
    ...overrides,
  };
}

describe('community admin moderation & contract remediation', () => {
  it('accepts community content counts in QueueSummary without strictObject failure', () => {
    const parseSummary = parseSchema(moderationSchemas, 'QueueSummary');
    const summary = parseSummary({
      school_id: 'buaa',
      waiting: 5,
      decided: 0,
      failed: 0,
      by_content_kind: {
        course: 1,
        mentor: 0,
        reply: 0,
        resource: 1,
        community_post: 2,
        community_comment: 1,
        boya_material: 1,
      },
      by_request_kind: {
        review: 3,
        report: 1,
        edit_request: 0,
        delete_request: 0,
        appeal: 1,
      },
      by_category: {},
    });
    expect(summary).toBeDefined();
  });

  it('accepts pending_community in AdminOverview and community in Closure.skipped_modules', () => {
    const parseOverview = parseSchema(sessionSchemas, 'AdminOverview');
    expect(
      parseOverview({
        generated_at: '2026-12-12T00:00:00Z',
        pending_reviews: 2,
        pending_community: 3,
        degraded_modules: [],
      }),
    ).toBeDefined();

    const parseClosure = parseSchema(sessionSchemas, 'Closure');
    expect(
      parseClosure({
        id: '0195f2ab-0000-7000-8000-000000000001',
        state: 'closed',
        revision: 1,
        requested_at: '2026-12-12T00:00:00Z',
        cooling_ends_at: '2026-12-19T00:00:00Z',
        completed_steps: ['assets', 'sessions', 'authorizations', 'content'],
        blocker: '',
        points_policy: 'forfeit_all_points_and_pending_deductions',
        profile_id: '0195f2ab-0000-7000-8000-000000000002',
        skipped_modules: ['community'],
      }),
    ).toBeDefined();
  });

  it('normalizes community-prefixed error codes including community_invalid_input', () => {
    expect(normalizeCode('community_not_found')).toBe('not_found');
    expect(normalizeCode('community_conflict')).toBe('conflict');
    expect(normalizeCode('community_forbidden')).toBe('forbidden');
    expect(normalizeCode('community_invalid_input')).toBe('invalid_input');
  });

  it('parses GET /api/v1/community/admin/entries/{id}', async () => {
    const entry = makeEntry({
      anonymous: true,
      author: { anonymous: true, display_name: 'Anonymous', is_viewer: false },
      images: ['ref-1'],
      revision: 1,
    });
    server.use(
      http.get('/api/v1/community/admin/entries/post-1', () => HttpResponse.json(entry)),
    );
    const api = new AcademicAdminApi(new Http(sessionFetch));
    await expect(api.adminCommunityEntry('post-1')).resolves.toEqual(entry);
  });

  it('requires taskQuery to validate before fetching entryQuery', async () => {
    const calls: string[] = [];
    server.use(
      http.get('/api/v1/moderation/tasks/task-1', () => {
        calls.push('/api/v1/moderation/tasks/task-1');
        return HttpResponse.json(makeTask({ school_id: 'other-school' }));
      }),
      http.get('/api/v1/community/admin/entries/:id', ({ params }) => {
        calls.push(`/api/v1/community/admin/entries/${String(params.id)}`);
        return HttpResponse.json({ code: 'not_found' }, { status: 404 });
      }),
    );

    const { container } = mountPanel();
    await vi.waitFor(() => {
      expect(container.textContent).toContain('page.errors.forbidden');
    });
    expect(calls).toEqual(['/api/v1/moderation/tasks/task-1']);
  });

  it('restores task and renders panel when retrying after a denied entry request', async () => {
    const task = makeTask();
    const entry = makeEntry({ images: [] });
    let denyEntry = true;

    server.use(
      http.get('/api/v1/moderation/tasks/task-1', () => HttpResponse.json(task)),
      http.get('/api/v1/community/admin/entries/post-1', () => {
        if (denyEntry) {
          return HttpResponse.json({ code: 'forbidden' }, { status: 403 });
        }
        return HttpResponse.json(entry);
      }),
    );

    const { container } = mountPanel();
    await vi.waitFor(() => {
      expect(container.textContent).toContain('page.errors.forbidden');
    });

    denyEntry = false;
    const retryBtn = [...container.querySelectorAll('button')].find((btn) =>
      btn.textContent?.includes('page.common.retry'),
    );
    expect(retryBtn).toBeDefined();
    retryBtn!.click();

    await vi.waitFor(() => {
      expect(container.textContent).toContain('Hello');
      expect(container.querySelector('#community-moderation-action')).not.toBeNull();
    });
  });

  it('keeps affirmative actions blocked while decoding or on corrupt image decode, allows hide/delete, and unblocks after per-image retry', async () => {
    const task = makeTask();
    const entry = makeEntry({ images: ['img-ok', 'img-corrupt'] });
    const decisions: unknown[] = [];
    server.use(
      http.get('/api/v1/moderation/tasks/task-1', () => HttpResponse.json(task)),
      http.get('/api/v1/community/admin/entries/post-1', () => HttpResponse.json(entry)),
      http.post('/api/v1/moderation/tasks/task-1/decisions', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...task, state: 'applied', revision: 3 });
      }),
    );

    const { container, getExposed } = mountPanel();

    // Wait until both fetched image elements are mounted in decoding/loading state.
    await vi.waitFor(() => {
      expect(container.querySelector('img[data-ref-id="img-ok"]')).not.toBeNull();
      expect(container.querySelector('img[data-ref-id="img-corrupt"]')).not.toBeNull();
    });

    // Before decode finishes, hasUnverifiedImages must still block publish & quickApprove.
    const actionSelect = container.querySelector<HTMLSelectElement>('#community-moderation-action')!;
    expect([...actionSelect.options].find((o) => o.value === 'publish')?.disabled).toBe(true);
    expect([...actionSelect.options].find((o) => o.value === 'hide')?.disabled).toBe(false);
    expect([...actionSelect.options].find((o) => o.value === 'delete')?.disabled).toBe(false);
    getExposed()?.quickApprove();
    await nextTick();
    expect(decisions).toHaveLength(0);

    // img-ok decodes successfully; img-corrupt fails to decode.
    dispatchImageDecode(container, 'img-ok', 'load');
    dispatchImageDecode(container, 'img-corrupt', 'error');
    await vi.waitFor(() => {
      expect(container.querySelector('[data-testid="community-image-error"]')).not.toBeNull();
    });
    expect(container.querySelector('[data-testid="community-images-unverified-alert"]')).not.toBeNull();
    expect([...actionSelect.options].find((o) => o.value === 'publish')?.disabled).toBe(true);
    getExposed()?.quickApprove();
    await nextTick();
    expect(decisions).toHaveLength(0);

    // Retry ONLY the failed image.
    const readyImage = container.querySelector('img[data-ref-id="img-ok"]');
    expect(readyImage?.getAttribute('src')).toBe('/api/v1/community/media/img-ok');
    const retryBtn = container.querySelector<HTMLButtonElement>('[data-testid="community-image-retry-img-corrupt"]')!;
    retryBtn.click();

    await vi.waitFor(() => {
      expect(container.querySelector('img[data-ref-id="img-corrupt"]')).not.toBeNull();
    });
    // Still blocked until the retried image finishes decoding.
    expect([...actionSelect.options].find((o) => o.value === 'publish')?.disabled).toBe(true);

    dispatchImageDecode(container, 'img-corrupt', 'load');
    await nextTick();
    expect(container.querySelector('[data-testid="community-image-error"]')).toBeNull();
    expect(container.querySelector('[data-testid="community-images-unverified-alert"]')).toBeNull();
    expect(readyImage?.isConnected).toBe(true);
    expect([...actionSelect.options].find((o) => o.value === 'publish')?.disabled).toBe(false);

    // quickApprove now succeeds and submits `publish`.
    getExposed()?.quickApprove();
    await vi.waitFor(() => expect(decisions).toHaveLength(1));
    expect(decisions[0]).toMatchObject({
      revision: 2,
      decision: {
        action: 'publish',
        object_id: 'community:post-1',
        revision: 3,
      },
    });
  });

  it.each(['report', 'appeal'] as const)('confirms dismiss with the specific risk for %s with broken images', async (kind) => {
    const task = makeTask({
      submission: { evidence: [], kind, object_id: 'community:post-1', reason: 'spam' },
    });
    const entry = makeEntry({ state: kind === 'appeal' ? 'removed' : 'published', images: ['img-broken'] });
    const decisions: unknown[] = [];
    server.use(
      http.get('/api/v1/moderation/tasks/task-1', () => HttpResponse.json(task)),
      http.get('/api/v1/community/admin/entries/post-1', () => HttpResponse.json(entry)),
      http.post('/api/v1/moderation/tasks/task-1/decisions', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...task, state: 'applied', revision: 3 });
      }),
    );
    confirm.mockReset().mockResolvedValue(true).mockResolvedValueOnce(false);
    const { container, getExposed } = mountPanel();
    await vi.waitFor(() => expect(container.querySelector('img[data-ref-id]')).not.toBeNull());
    dispatchImageDecode(container, 'img-broken', 'error');
    await nextTick();
    const select = container.querySelector<HTMLSelectElement>('#community-moderation-action')!;
    const options = [...select.options];
    expect(options.find((o) => o.value === 'dismiss')?.disabled).toBe(false);
    if (kind === 'appeal') {
      expect(options.find((o) => o.value === 'restore')?.disabled).toBe(true);
      getExposed()?.quickApprove();
      expect(confirm).not.toHaveBeenCalled();
      getExposed()?.focusReject();
      await nextTick();
      container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    } else {
      expect(options.find((o) => o.value === 'hide')?.disabled).toBe(false);
      expect(options.find((o) => o.value === 'delete')?.disabled).toBe(false);
      getExposed()?.quickApprove();
    }
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledWith(kind === 'appeal'
      ? 'page.moderation.dismissUnverifiedAppeal'
      : 'page.moderation.dismissUnverifiedReport'));
    expect(decisions).toHaveLength(0);
    container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(decisions).toHaveLength(1));
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(decisions[0]).toMatchObject({ decision: { action: 'dismiss' } });
  });

  it.each(['hide', 'delete'])('allows %s without dismiss confirmation when a report image fails', async (action) => {
    const task = makeTask({
      submission: { evidence: [], kind: 'report', object_id: 'community:post-1', reason: 'spam' },
    });
    const decisions: unknown[] = [];
    server.use(
      http.get('/api/v1/moderation/tasks/task-1', () => HttpResponse.json(task)),
      http.get('/api/v1/community/admin/entries/post-1', () =>
        HttpResponse.json(makeEntry({ images: ['img-broken'] }))),
      http.post('/api/v1/moderation/tasks/task-1/decisions', async ({ request }) => {
        decisions.push(await request.json());
        return HttpResponse.json({ ...task, state: 'applied', revision: 3 });
      }),
    );
    confirm.mockReset().mockResolvedValue(false);
    const { container } = mountPanel();
    await vi.waitFor(() => expect(container.querySelector('img[data-ref-id]')).not.toBeNull());
    dispatchImageDecode(container, 'img-broken', 'error');
    const select = container.querySelector<HTMLSelectElement>('#community-moderation-action')!;
    select.value = action;
    select.dispatchEvent(new Event('change'));
    await nextTick();
    container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    await vi.waitFor(() => expect(decisions).toHaveLength(1));
    expect(decisions[0]).toMatchObject({ decision: { action, object_id: 'community:post-1' } });
    expect(confirm).not.toHaveBeenCalled();
  });

  it('renders attachments in deterministic order and localizes zone, channel, boya methods and stages', async () => {
    const task = makeTask({ content_kind: 'boya_material' });
    const entry = makeEntry({
      kind: 'boya_material',
      zone: 'mutual_aid',
      channel: 'boya',
      attendance_tags: [
        { method: 'qr', stages: ['check_in', 'check_out'] },
      ],
      check_in_attachment: { image: 'ref-in' },
      check_out_attachment: { image: 'ref-out' },
      images: ['ref-extra-1', 'ref-extra-2'],
    });

    server.use(
      http.get('/api/v1/moderation/tasks/task-1', () => HttpResponse.json(task)),
      http.get('/api/v1/community/admin/entries/post-1', () => HttpResponse.json(entry)),
    );

    const { container } = mountPanel();

    await vi.waitFor(() => {
      const renderedRefs = [...container.querySelectorAll<HTMLImageElement>('img[data-ref-id]')].map(
        (img) => img.getAttribute('data-ref-id'),
      );
      expect(renderedRefs).toEqual(['ref-in', 'ref-out', 'ref-extra-1', 'ref-extra-2']);
    });

    for (const refId of ['ref-in', 'ref-out', 'ref-extra-1', 'ref-extra-2']) {
      dispatchImageDecode(container, refId, 'load');
    }
    await vi.waitFor(() => {
      expect(container.querySelectorAll('[data-testid="community-image-loading"]')).toHaveLength(0);
    });

    expect(container.textContent).toContain('page.moderation.communityZones.mutual_aid / page.moderation.communityChannels.boya');
    expect(container.textContent).toContain('page.moderation.boyaMethods.qr · page.moderation.boyaStages.check_in / page.moderation.boyaStages.check_out');
  });

  it('ships complete 8-locale keys for removed_media_retention_days, community enums, image retry, and invalid_input', () => {
    const locales = [zhCN, enUS, frFR, ruRU, jaJP, koKR, esES, arEG];
    for (const locale of locales) {
      expect(locale.policyCenter.descriptors.policy.community.removed_media_retention_days.title).toBeTruthy();
      expect(locale.policyCenter.descriptors.policy.community.removed_media_retention_days.description).toBeTruthy();
      expect(Object.keys(locale.page.moderation.communityZones).sort()).toEqual(['mutual_aid', 'square']);
      expect(Object.keys(locale.page.moderation.communityChannels).sort()).toEqual([
        'agency', 'boya', 'campus', 'course', 'errand', 'market', 'resource', 'team',
      ]);
      expect(Object.keys(locale.page.moderation.boyaMethods).sort()).toEqual([
        'qr', 'roll_call', 'self', 'signature',
      ]);
      expect(Object.keys(locale.page.moderation.boyaStages).sort()).toEqual([
        'check_in', 'check_out',
      ]);
      expect(locale.page.moderation.communityImageLoading).toBeTruthy();
      expect(locale.page.moderation.communityImageError).toBeTruthy();
      expect(locale.page.moderation.communityImageRetry).toBeTruthy();
      expect(locale.page.moderation.communityImagesUnverified).toBeTruthy();
      expect(locale.page.moderation.dismissUnverifiedAppeal).toBeTruthy();
      expect(locale.page.moderation.dismissUnverifiedReport).toBeTruthy();
      expect(locale.page.errors.write_response_unrecognized).toBeTruthy();
      expect(locale.page.errors.invalid_input).toBeTruthy();
    }
  });
});
