import type { components } from '@stuhelper/sdk/generated/open-platform';

import { type Http, segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { open_platformSchemas } from '#/shared/api/schemas/open-platform';

type Schemas = components['schemas'];
export type Application = Omit<Schemas['Application'], 'note'>;
export type ApplicationState = Application['state'];
export type OverdueApplication = Schemas['OverdueNoticeApplication'];
export type Scope = Schemas['Scope'];
export type Policy = Schemas['Policy'];
export type ReviewInput = Schemas['ReviewInput'];

const schemas = open_platformSchemas;
const parse = {
  app: parseSchema<Schemas['Application']>(schemas, 'Application'),
  adminApp: parseSchema<Schemas['AdminApplication']>(schemas, 'AdminApplication'),
  apps: parseSchema<Schemas['AdminApplications']>(schemas, 'AdminApplications'),
  overdue: parseSchema<Schemas['OverdueNoticeApplications']>(schemas, 'OverdueNoticeApplications'),
};

/** Scopes in contract order; each is approved separately. */
export const scopes: Scope[] = ['student_status', 'schools', 'qq_binding_status', 'qq_binding_details', 'profile', 'schedule', 'catalog', 'public_reviews'];
export const pageSize = 100;
/** Server limits for a policy, from the contract. */
export const policyLimits = { grantSeconds: 31_536_000, tokenSeconds: 3600, dailyQuota: 1_000_000 };

/** Developer applications as reviewed by an open-platform administrator. */
export class OpenPlatformAdmin {
  constructor(private readonly http: Http) {}

  app(id: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/open-platform/admin/apps/${segment(id)}`, parse.adminApp, { signal });
  }

  async apps(after: string, signal?: AbortSignal, state?: ApplicationState) {
    const page = await this.http.json('/api/v1/open-platform/admin/apps', parse.apps, { query: { after, limit: pageSize, state }, signal });
    // The contract omits the cursor on the last page.
    return { items: page.items, next: page.next ?? '' };
  }

  async overdue(after: string, signal?: AbortSignal) {
    const page = await this.http.json('/api/v1/open-platform/admin/notices/overdue', parse.overdue, { query: { after, limit: pageSize }, signal });
    return { items: page.items, next: page.next ?? '' };
  }

  /**
   * Approve with the scopes and limits that apply, request changes, or suspend.
   * Suspending revokes existing user grants; approving again does not restore them.
   */
  review(id: string, body: ReviewInput, key: string) {
    return this.http.json(`/api/v1/open-platform/admin/apps/${segment(id)}/review`, parse.app, { method: 'POST', body, key });
  }
}

export function useOpenPlatformAdmin() {
  return new OpenPlatformAdmin(useHttp());
}
