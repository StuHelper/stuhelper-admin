import { http, HttpResponse } from 'msw';

export const mswSessionFixture = {
  authenticated: true as const,
  administrator: true,
  consent_required: false as const,
  phone_bound: true,
  content_school_id: '4111010006',
  csrf_token: 'msw-csrf-token-0123456789abcdef0123456789ab',
  expires_at: '2026-12-31T23:59:59Z',
  event_retry_reader: true,
  event_retry_operator: true,
  profile: {
    id: '01960000-0000-7000-8000-000000000001',
    nickname: 'MSW Operator',
    nickname_required: false,
    bio: '',
    revision: 1,
    visibility: {
      school: true,
      badge: true,
      department: true,
      grade: true,
      reviews: true,
      resources: true,
    },
    group_card_consent: {
      school: false,
      grade: false,
      department: false,
      name: false,
      student_id: false,
      gender: false,
      nickname: true,
    },
  },
};

export const mswOverviewFixture = {
  school_id: '4111010006',
  generated_at: '2026-12-09T12:00:00Z',
  pending_reviews: 4,
  pending_community: 3,
  pending_resources: 2,
  pending_avatars: 0,
  pending_nicknames: 0,
  pending_account_deletions: 1,
  pending_teacher_homepage_matches: 2,
  pending_teacher_homepage_requests: 1,
  pending_teacher_homepage_complaints: 1,
  pending_student_verifications: 1,
  pending_teacher_verifications: 0,
  pending_verifications: 1,
  pending_feedback: 3,
  pending_refunds: 1,
  pending_open_apps: 0,
  open_guard_cases: 1,
  blocked_storage_jobs: 0,
  outbox_dead_letters: 0,
  oldest_pending_at: '2026-12-09T11:00:00Z',
  guard_tide_mode: 'normal',
  modules: [
    { id: 'platform', state: 'ready', health: 'available', ready: true },
    { id: 'moderation', state: 'ready', health: 'available', ready: true },
    { id: 'guard', state: 'ready', health: 'available', ready: true },
  ],
  degraded_modules: [] as string[],
};

export const mswSchoolOptionsFixture = {
  default_school_id: '4111010006',
  items: [
    { id: '4111010006', name: 'Beihang University' },
    { id: '4111010003', name: 'Tsinghua University' },
  ],
};

export const mswModerationSummaryFixture = {
  school_id: '4111010006',
  waiting: 0,
  decided: 0,
  failed: 0,
  by_content_kind: {
    course: 0,
    mentor: 0,
    reply: 0,
    resource: 0,
    teacher_homepage: 0,
  },
  by_request_kind: {
    review: 0,
    report: 0,
    edit_request: 0,
    delete_request: 0,
    appeal: 0,
  },
  by_category: {},
};

const guardCategories = [
  'catalog.list',
  'catalog.detail',
  'teacher.list',
  'teacher.detail',
  'review.read',
  'resource.meta',
  'resource.download',
  'search',
] as const;

const guardRules = [
  'quota',
  'script',
  'coverage',
  'network',
  'download_bytes',
  'download_repeats',
  'download_connections',
] as const;

const levelActions = ['allow', 'rate_limit', 'captcha', 'captcha', 'suspend'] as const;

const mswRulesConfig = {
  rules: guardCategories.flatMap((category) =>
    guardRules.map((rule) => ({
      rule,
      category,
      mode: 'enforce' as const,
      thresholds: [
        {
          window_seconds: 60,
          source: 'automatic' as const,
          auto_min: 10,
          auto_max: 200,
        },
      ],
    })),
  ),
  actions: guardCategories.flatMap((category) =>
    levelActions.map((action, level) => ({
      level,
      category,
      action,
    })),
  ),
  tides: guardCategories.map((category) => ({
    category,
    mode: 'normal' as const,
    multiplier: 1,
  })),
  signals: guardRules.map((rule) => ({
    rule,
    weight: 20,
    decay_seconds: 3600,
  })),
};

const mswCaptchaConfig = {
  enabled: true,
  emergency_quota_only: false,
  scenes: [
    { level: 1, scene_id: 'scene-l1' },
    { level: 2, scene_id: 'scene-l2' },
    { level: 3, scene_id: 'scene-l3' },
  ],
  categories: guardCategories.map((category) => ({
    category,
    enabled: true,
  })),
};

const mswRulesRevision = {
  revision: 1,
  published_at: '2026-12-09T00:00:00Z',
  configuration: mswRulesConfig,
};

const mswCaptchaRevision = {
  revision: 1,
  published_at: '2026-12-09T00:00:00Z',
  configuration: mswCaptchaConfig,
};

export const mswGuardDashboardFixture = {
  active: {
    rules: mswRulesRevision,
    captcha: mswCaptchaRevision,
  },
  drafts: {},
  auto_thresholds: [],
  shadow: [],
  captcha_usage: { calls: 12, remaining: 988 },
  runtime: { rules_shadow_only: false, captcha_enabled: true },
  access: { rules_manage: true, captcha_manage: true },
};

export const mswGuardRulesViewFixture = {
  active: mswRulesRevision,
};

export const mswGuardCaptchaViewFixture = {
  active: mswCaptchaRevision,
};

let mswPolicyValue = 300;
let mswPolicyRevision = 1;
const mswPolicyRevisions = [
  {
    revision: 1,
    value: 300,
    previous_value: 180,
    updated_by: 'msw-init',
    reason: 'Initial MSW baseline',
    updated_at: '2026-12-09T10:00:00Z',
  },
];

export const adminMockHandlers = [
  http.get('/api/v1/system/capabilities', () =>
    HttpResponse.json({
      api_version: 1,
      capabilities: [
        'moderation.tasks',
        'moderation.feedback',
        'media.avatar-review',
        'profiles.nickname-review',
        'guard.view',
        'guard.evidence.read',
        'billing.commerce',
        'billing.manage',
        'media.policy.manage',
        'information-query.query',
        'open-platform.manage',
      ],
    }),
  ),
  http.get('/api/v1/session/admin/navigation', () =>
    HttpResponse.json({ all: true, paths: [] }),
  ),
  http.get('/api/v1/auth/session', () => HttpResponse.json(mswSessionFixture)),
  http.get('/api/v1/admin/legal/documents', () =>
    HttpResponse.json({ items: [], total: 0 }),
  ),
  http.get('/api/v1/moderation/tasks/summary', ({ request }) => {
    const schoolId = new URL(request.url).searchParams.get('school_id') || '4111010006';
    return HttpResponse.json({ ...mswModerationSummaryFixture, school_id: schoolId });
  }),
  http.get('/api/v1/moderation/tasks/page', () =>
    HttpResponse.json({ items: [], next_cursor: '' }),
  ),
  http.get('/api/v1/moderation/tasks', () => HttpResponse.json([])),
  http.get('/api/v1/media/review/profile-avatars', () => HttpResponse.json({ items: [] })),
  http.get('/api/v1/profiles/admin/nickname-reviews', () => HttpResponse.json({ items: [] })),
  http.get('/api/v1/guard/admin/policy', () => HttpResponse.json(mswGuardDashboardFixture)),
  http.get('/api/v1/guard/admin/policy/rules', () => HttpResponse.json(mswGuardRulesViewFixture)),
  http.get('/api/v1/guard/admin/policy/captcha', () => HttpResponse.json(mswGuardCaptchaViewFixture)),
  http.get('/api/v1/guard/admin/policy/history', () => HttpResponse.json({ items: [] })),
  http.get('/api/v1/guard/admin/policy/audit', () => HttpResponse.json({ items: [] })),
  http.get('/api/v1/guard/admin/reading-cases', () => HttpResponse.json({ items: [] })),
  http.get('/api/v1/admin/school-options', () => HttpResponse.json(mswSchoolOptionsFixture)),
  http.get('/api/v1/admin/overview', ({ request }) => {
    const schoolId = new URL(request.url).searchParams.get('school_id') || '4111010006';
    return HttpResponse.json({
      ...mswOverviewFixture,
      school_id: schoolId,
      generated_at: new Date().toISOString(),
    });
  }),
  http.post('/api/v1/information-query/users/search', () =>
    HttpResponse.json({
      has_more: false,
      items: [
        {
          account: 'Y2FzZG9vcg:dXNlci0zNjAtZGVtbw',
          nickname: 'MSW Demo User',
          short_id: 'MSW01',
          school: 'Beihang University',
        },
      ],
    }),
  ),
  http.get('/api/v1/admin/users/:principal/overview', ({ params, request }) => {
    const schoolId = new URL(request.url).searchParams.get('school_id') || '4111010006';
    return HttpResponse.json({
      principal: String(params.principal),
      school_id: schoolId,
      generated_at: new Date().toISOString(),
      account: { authorized: true, status: 'active', active_sessions: 2 },
      verification: { authorized: true, student_active: true, teacher_active: false, student_schools: [schoolId] },
      profile: { authorized: true, profile_id: '01960000-0000-7000-8000-000000000002', nickname: 'MSW Demo User' },
      qq_binding: { authorized: true, bound: true, masked_label: '12****89' },
      content: { authorized: true, review_count: 3, resource_count: 1 },
      billing: { authorized: true, points_balance: 120, ivory_minor: 0, open_orders_count: 0 },
      guard: { authorized: true, restricted: false, open_cases: 0 },
      degraded_domains: [],
    });
  }),
  http.get('/api/v1/platform/admin/policies/schema', () =>
    HttpResponse.json([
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
    ]),
  ),
  http.get('/api/v1/platform/admin/policies', () =>
    HttpResponse.json([
      {
        key: 'reviews.edit_withdraw_window_seconds',
        value: mswPolicyValue,
        revision: mswPolicyRevision,
        source: 'global',
      },
    ]),
  ),
  http.get('/api/v1/platform/admin/policies/:key/revisions', () =>
    HttpResponse.json(mswPolicyRevisions),
  ),
  http.put('/api/v1/platform/admin/policies/:key', async ({ params, request }) => {
    const body = (await request.json()) as { value: number; reason: string };
    const prev = mswPolicyValue;
    mswPolicyValue = Number(body.value);
    mswPolicyRevision += 1;
    mswPolicyRevisions.unshift({
      revision: mswPolicyRevision,
      value: mswPolicyValue,
      previous_value: prev,
      updated_by: 'msw-operator',
      reason: body.reason,
      updated_at: new Date().toISOString(),
    });
    return HttpResponse.json({
      key: String(params.key),
      value: mswPolicyValue,
      revision: mswPolicyRevision,
      source: 'global',
    });
  }),
  http.post('/api/v1/platform/admin/policies/:key/rollback', async ({ params, request }) => {
    const body = (await request.json()) as { target_revision: number; reason: string };
    const target = mswPolicyRevisions.find((r) => r.revision === body.target_revision);
    const prev = mswPolicyValue;
    mswPolicyValue = target ? target.value : 300;
    mswPolicyRevision += 1;
    mswPolicyRevisions.unshift({
      revision: mswPolicyRevision,
      value: mswPolicyValue,
      previous_value: prev,
      updated_by: 'msw-operator',
      reason: body.reason,
      updated_at: new Date().toISOString(),
    });
    return HttpResponse.json({
      key: String(params.key),
      value: mswPolicyValue,
      revision: mswPolicyRevision,
      source: 'global',
    });
  }),
];
