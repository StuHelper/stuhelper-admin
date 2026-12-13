import { expect, it, vi } from 'vitest';
import type { Component } from 'vue';
import { checkNumber, fillNumber, mountForm } from '../../../tests/support/form-page';
import CatalogEditForm from '#/features/academic/CatalogEditForm.vue';
import DirectoryProjectionView from '#/features/academic/DirectoryProjectionView.vue';
import HeatWeightsView from '#/features/academic/HeatWeightsView.vue';
import RecommendationSettings from '#/features/academic/RecommendationSettings.vue';
import TeacherRefreshScheduleCard from '#/features/academic/TeacherRefreshScheduleCard.vue';
import PricePanel from '#/features/billing/PricePanel.vue';
import ArchiveSettingsView from '#/features/groups/ArchiveSettingsView.vue';
import ConfigPanel from '#/features/groups/ConfigPanel.vue';
import SettingsView from '#/features/information-query/SettingsView.vue';
import LifecyclePolicyCard from '#/features/media/LifecyclePolicyCard.vue';
import NotificationSettingsView from '#/features/notifications-settings/NotificationSettingsView.vue';
import PhoneAdmissionPolicy from '#/features/sessions/PhoneAdmissionPolicy.vue';
import SessionLifetimePolicy from '#/features/sessions/SessionLifetimePolicy.vue';
import ContributionPolicyCard from '#/features/storage/ContributionPolicyCard.vue';
import CustodyTermPolicyCard from '#/features/storage/CustodyTermPolicyCard.vue';
import AttemptPolicyCard from '#/features/verification/AttemptPolicyCard.vue';
import ExternalIdentityPolicyCard from '#/features/verification/ExternalIdentityPolicyCard.vue';
import SchoolConfigurationForm from '#/features/verification/SchoolConfigurationForm.vue';

const day = 86400;
const phone = { reauthenticate_seconds: 600, number_interval_seconds: 60, number_hourly: 5, account_hourly: 10, global_hourly: 100 };
const group = {
  accept_alumni: false, accept_temporary: true, auto_actions: ['warn'], auto_card: false, block_links: false,
  bot_enabled: true, card_template: '{name}', check_card: true, cooldown_seconds: 300, dice_sides: 6,
  frequency_limit: 8, frequency_seconds: 10, discoverable: true, category: 'course', description: 'Demo', password_hint: '',
  grace_policy_managed: false, grace_seconds: 72 * 3600, id: 'test', keywords: [], mode: 'before', mute_probability: 10, mute_seconds: 60,
  name: 'Test', number: '10001', password_set: false, pity: 10, remind_card: true, reminder_seconds: 24 * 3600,
  repeat_threshold: 5, require_student: true, require_qq_connect: false, retention_seconds: 7 * day,
  revision: 3, rules_template: 'Demo', school: 'school', warning_limit: 3, welcome: 'Demo',
};
type Field = [selector: string, valid: number, invalid: number[], optional?: boolean];
type Example = {
  page: string; component: Component; data?: unknown; props?: Record<string, unknown>;
  fields: Field[]; open?: string;
};
const cases: Example[] = [
  {
    page: 'school', component: SchoolConfigurationForm,
    props: { school: { id: '4111010006', methods: [], material_types: [], revision: 1, newcomer_days: 7, school_data_recheck_days: 9 }, locked: false, saving: false, canCancelPending: false },
    fields: [['#verificationview-field-9', 366, [-1, 0.5, 367]], ['#verificationview-field-school-data', 365, [-1, 0.5, 366]]],
  },
  {
    page: 'verification attempts', component: AttemptPolicyCard, props: { active: true },
    data: { revision: 1, limits: { account_attempts_per_hour: 3, account_attempts_per_day: 6, ip_attempts_per_hour: 10 },
      deployment_ceiling: { account_attempts_per_hour: 6, account_attempts_per_day: 12, ip_attempts_per_hour: 20 } },
    fields: [['#verification-attempt-account_attempts_per_hour', 6, [0, 1.5, 7]], ['#verification-attempt-account_attempts_per_day', 12, [0, 1.5, 13]], ['#verification-attempt-ip_attempts_per_hour', 20, [0, 1.5, 21]]],
  },
  {
    page: 'external identity', component: ExternalIdentityPolicyCard, props: { active: true, school: 'school' },
    data: { revision: 1, limits: { attempts_per_hour: 2, attempts_per_day: 4 }, deployment_ceiling: { attempts_per_hour: 4, attempts_per_day: 8 } },
    fields: [['input[id$="-attempts_per_hour"]', 4, [0, 1.5, 5]], ['input[id$="-attempts_per_day"]', 8, [0, 1.5, 9]]],
  },
  {
    page: 'course', component: CatalogEditForm, props: { entry: { id: 'test', name: 'Test', kind: 'course', credits: 2, revision: 1 } },
    fields: [['input[role=spinbutton]', 1.5, [-1, 101]]],
  },
  {
    page: 'directory', component: DirectoryProjectionView,
    data: { published: null, latest_failure: null, latest_run: null, source_revision: 1, published_revision: 0, source_revision_lag: 1, pending_rebuild: false },
    fields: [['#directory-cutoff-year', 2200, [2022, 2023.5, 2201]]],
  },
  {
    page: 'schedule', component: TeacherRefreshScheduleCard, props: { school: 'school' },
    data: { revision: 1, time_zone: 'Asia/Shanghai', updated_at: null, policy: { enabled: true, days: [2], start_minute: 60, window_minutes: 15 } },
    fields: [['#teacher-refresh-schedule-minutes', 120, [4, 5.5, 121]]],
  },
  {
    page: 'heat', component: HeatWeightsView,
    data: { revision: 1, weights: { view_weight: 1, favorite_weight: 2, review_weight: 3, interaction_weight: 4 }, window_days: 7, verified_window_days: 30 },
    fields: [['#heat-window-days', 30, [0, 1.5, 31]], ...['view', 'favorite', 'review', 'interaction'].map((key): Field => ['#heat-' + key + '_weight', 0.5, [-1, 1000001]])],
  },
  {
    page: 'recommendations', component: RecommendationSettings,
    data: { revision: 1, minimum_samples: 10, average_at: 2, recommended_at: 3, strongly_recommended_at: 4 },
    fields: [['#recommendation-minimum_samples', 1000, [0, 1.5, 1001]], ['#recommendation-average_at', 1.5, [0, 6]], ['#recommendation-recommended_at', 3.5, [0, 6]], ['#recommendation-strongly_recommended_at', 4.5, [0, 6]]],
  },
  {
    page: 'query', component: SettingsView,
    data: { revision: '1', bot_enabled: true, bot_configured: true, retention_months: 24, prune_paused: false, authorized_groups: [] },
    fields: [['#query-retention-months', 120, [11, 12.5, 121]]],
  },
  {
    page: 'archive', component: ArchiveSettingsView,
    data: { revision: 1, automatic_enrollment: { enabled: false, platforms: [], until: null }, retention_days: 30, worker: { state: 'unreported', reported_revision: null, reported_at: null } },
    fields: [['#archive-retention-days', 365, [0, 1.5, 366]]],
  },
  {
    page: 'groups', component: ConfigPanel, data: group, props: { group: 'test' },
    fields: [['#group-grace', 1.5, [0, 0.00001, 8761]], ['#group-reminder', 0.5, [-1, 0.00001, 8761]], ['#group-retention', 0.5, [-1, 0.00001, 366]],
      ...Object.entries({ 'frequency-seconds': 86400, 'frequency-limit': 10000, repeat: 1000, warnings: 10000, dice: 1000000, 'mute-probability': 100, 'mute-seconds': 2592000, cooldown: 31536000, pity: 10000 })
        .map(([key, max]): Field => ['#group-' + key, max, [-1, 0.5, max + 1]])],
  },
  {
    page: 'price', component: PricePanel, props: { resourceId: 'test' },
    data: { resource_id: 'test', points: 8, ivory_minor: 10 },
    fields: [['#resource-price-points', 1, [0, 1.5, Number.MAX_SAFE_INTEGER + 1], true], ['#resource-price-ivory', 0.01, [0, -1, 0.001], true]],
  },
  {
    page: 'custody', component: CustodyTermPolicyCard,
    data: { revision: 1, max_term_seconds: 2 * day, hard_max_term_seconds: 5 * day },
    fields: [['#custody-term-limit', 5, [0, 1.5, 6]]],
  },
  {
    page: 'contribution', component: ContributionPolicyCard,
    data: { current: { revision: 1, settings: { adapters: ['test'], min_bytes: 1, max_bytes: 100, min_term_seconds: 2 * day, max_term_seconds: 20 * day, exit_target_seconds: 5 * day, max_per_owner: 3, renewal_notice_seconds: 3 * day } }, registered_adapters: ['test'], max_per_owner_ceiling: 7 },
    fields: [['#contribution-policy-minBytes', 2, [0, 1.5, 101]], ['#contribution-policy-maxBytes', 1024, [0, 1.5, 2 ** 46 + 1]], ['#contribution-policy-owner-limit', 7, [0, 1.5, 8]], ...['minTerm', 'maxTerm', 'exitTarget', 'renewalNotice'].map((key): Field => ['#contribution-policy-' + key, 10, [0, 1.5, 367]])],
  },
  {
    page: 'phone', component: PhoneAdmissionPolicy, open: 'button[aria-controls=phone-admission-form]',
    data: { effective: phone, deployment_limits: phone, version: 1 },
    fields: Object.entries(phone).map(([key, max]): Field => ['#phone-policy-' + key, key === 'number_interval_seconds' ? 3600 : 1, [0, 1.5, key === 'number_interval_seconds' ? 3601 : max + 1]]),
  },
  {
    page: 'session lifetime', component: SessionLifetimePolicy, open: 'button[aria-controls=session-lifetime-form]',
    data: { idle_seconds: 2 * day, absolute_seconds: 30 * day, audit_retention_months: 12, version: 1 },
    fields: [['#session-idle-duration', 1, [0, 1.5, 366]], ['#session-absolute-duration', 365, [0, 1.5, 366]], ['#session-audit-retention', 120, [0, 1.5, 121]]],
  },
  {
    page: 'notifications', component: NotificationSettingsView,
    data: { revision: 1, read_retention_seconds: 7 * day, unread_retention_seconds: 30 * day, aggregation_seconds: 300 },
    fields: [['#read_retention_seconds', 180, [0, 1.5, 181]], ['#unread_retention_seconds', 365, [0, 1.5, 366]], ['#aggregation_seconds', 6, [0, 1.5, 525601]]],
  },
  {
    page: 'media lifecycle', component: LifecyclePolicyCard,
    data: { revision: 1, upload_ttl_seconds: 60, unreferenced_ttl_seconds: 120, pending_approval_ttl_seconds: 600 },
    fields: [['#media-lifecycle-upload_ttl_seconds', 90, [59, 61.5, 86401]], ['#media-lifecycle-unreferenced_ttl_seconds', 180, [59, 61.5, 86401]], ['#media-lifecycle-pending_approval_ttl_seconds', 86400, [59, 61.5, 86401]]],
  },
];

it.each(cases)('checks numeric drafts and previews changes in $page', async (example) => {
  const { root, dispose } = await mountForm(example.component, async () => Response.json(example.data), example.props);
  try {
    if (example.open) root.querySelector<HTMLButtonElement>(example.open)!.click();
    for (const [selector, valid, invalid, optional] of example.fields) {
      await vi.waitFor(() => expect(root.querySelector(selector), selector + ' ' + root.textContent?.slice(0, 120)).toBeTruthy());
      await checkNumber(root.querySelector<HTMLInputElement>(selector)!, valid, invalid, optional);
    }
  } finally {
    dispose();
  }
});

it('shows the school grace policy read-only and preserves the observed seconds on group updates', async () => {
  const writes: unknown[] = [];
  const { root, dispose } = await mountForm(ConfigPanel, async (_url, options) => {
    if (String(_url).includes('/policies/schema')) {
      expect(new URL(String(_url), location.origin).searchParams.get('school_id')).toBe(group.school);
      return Response.json([{
        key: 'groups.grace_period_days', module: 'groups', title_key: 'title', description_key: 'description',
        value_type: 'int', scope: 'school_overridable', default: 3,
      }]);
    }
    if (options?.method === 'PUT') writes.push(JSON.parse(String(options.body)));
    return Response.json({ ...group, grace_policy_managed: true });
  }, { group: 'test' });
  try {
    await vi.waitFor(() => expect(root.querySelector('#group-grace')).toBeTruthy());
    const grace = root.querySelector<HTMLInputElement>('#group-grace')!;
    expect(grace.readOnly).toBe(true);
    expect(grace.value).toBe('72');
    await vi.waitFor(() => expect(root.querySelector('a[href*="groups.grace_period_days"]')).toBeTruthy());
    const link = root.querySelector<HTMLAnchorElement>('a[href*="groups.grace_period_days"]')!;
    expect(new URL(link.href).searchParams.get('school')).toBe(group.school);
    await fillNumber(root.querySelector<HTMLInputElement>('#group-reminder')!, '2.5');
    root.querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    await vi.waitFor(() => expect(writes).toEqual([expect.objectContaining({
      grace_seconds: group.grace_seconds, reminder_seconds: 9000, expected_revision: 3,
    })]));
    expect(writes[0]).not.toHaveProperty('grace_policy_managed');
  } finally {
    dispose();
  }
});

it('omits the school grace editor when the policy schema excludes the group setting', async () => {
  const { root, dispose } = await mountForm(ConfigPanel, async path =>
    Response.json(String(path).includes('/policies/schema') ? [] : { ...group, grace_policy_managed: true }), { group: 'test' });
  try {
    await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>('#group-grace')?.readOnly).toBe(true));
    expect(root.querySelector('a[href*="groups.grace_period_days"]')).toBeNull();
  } finally {
    dispose();
  }
});
