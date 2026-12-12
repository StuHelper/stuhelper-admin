import { describe, expect, it } from 'vitest';

import { guardSchemas } from '#/shared/api/schemas/guard';
import { moderationSchemas } from '#/shared/api/schemas/moderation';
import { sessionSchemas } from '#/shared/api/schemas/session';
import { isValidWith } from '#/shared/api/validate';

import {
  mswGuardCaptchaViewFixture,
  mswGuardDashboardFixture,
  mswGuardRulesViewFixture,
  mswModerationSummaryFixture,
  mswOverviewFixture,
  mswSchoolOptionsFixture,
  mswSessionFixture,
} from './handlers';

describe('dev MSW fixtures', () => {
  it('conform strictly to session, overview, school-options, guard, and moderation schemas', () => {
    expect(isValidWith(sessionSchemas.Session!, mswSessionFixture)).toBe(true);
    expect(isValidWith(sessionSchemas.AdminOverview!, mswOverviewFixture)).toBe(true);
    expect(isValidWith(sessionSchemas.AdminSchoolOptions!, mswSchoolOptionsFixture)).toBe(true);
    expect(isValidWith(guardSchemas.GuardPolicyDashboard!, mswGuardDashboardFixture)).toBe(true);
    expect(isValidWith(guardSchemas.RulesPolicyView!, mswGuardRulesViewFixture)).toBe(true);
    expect(isValidWith(guardSchemas.CaptchaPolicyView!, mswGuardCaptchaViewFixture)).toBe(true);
    expect(isValidWith(moderationSchemas.QueueSummary!, mswModerationSummaryFixture)).toBe(true);
  });
});
