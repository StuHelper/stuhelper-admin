import type { components } from '@stuhelper/sdk/generated/platform-eligibility';

import { type Http, segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { platform_eligibilitySchemas } from '#/shared/api/schemas/platform-eligibility';

type Schemas = components['schemas'];
export type Rule = Schemas['Rule'];
export type Change = Schemas['Change'];
export type Action = Schemas['Action'];
export type Condition = Rule['conditions'][number];

const schemas = platform_eligibilitySchemas;
const parse = { rule: parseSchema<Rule>(schemas, 'Rule') };

/** Every configurable action, in the order of the platform's action catalog. */
export const actions: Action[] = [
  'content.enter',
  'read_full',
  'vote',
  'bookmark',
  'report',
  'resources.discover',
  'resources.download.public',
  'resources.download.restricted',
  'resources.purchase',
  'membership.purchase',
  'publish_course',
  'publish_mentor',
  'reply',
  'resources.upload',
  'reply_teacher',
];
/** Conditions an action may require; signing in is always required by the caller. */
export const conditions: Condition[] = [
  'content_access',
  'campus_eligibility',
  'phone_bound',
  'identity_verified',
];
/** The platform-wide default applies wherever a school has no rule of its own. */
export const everySchool = '*';

/**
 * Action eligibility rules owned by the platform. A read returns the rule in
 * effect for the school. The opaque version applies to that school's action
 * and includes the inherited site revision. Save with the version read.
 */
export class EligibilityAdmin {
  constructor(private readonly http: Http) {}

  rule(school: string, action: Action, signal?: AbortSignal) {
    return this.http.json(`/api/v1/platform/eligibility/${segment(school)}/${segment(action)}`, parse.rule, { signal });
  }

  save(school: string, action: Action, body: Change, key: string) {
    return this.http.json(`/api/v1/platform/eligibility/${segment(school)}/${segment(action)}`, parse.rule, { method: 'PUT', body, key });
  }
}

export function useEligibilityAdmin() {
  return new EligibilityAdmin(useHttp());
}
