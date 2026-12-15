import type { components, operations } from '@stuhelper/sdk/generated/platform-admin';

import { type Http, segment } from '#/shared/api/http';
import { parseSchema, stringList } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { platform_adminSchemas } from '#/shared/api/schemas/platform-admin';

type Schemas = components['schemas'];
export type Role = Schemas['AdminRole'];
export type RoleInput = Schemas['AdminRoleInput'];
export type Scope = Schemas['AdminScope'];
export type Effective = Schemas['AdminEffective'];
export type Grant = Effective['grants'][number];
export type Mutation = Schemas['AdminMutation'];
export type Audit = Schemas['AdminAudit'];
export type AuditPage = Schemas['AdminAuditPage'];

const schemas = platform_adminSchemas;
const parse = {
  audit: parseSchema<AuditPage>(schemas, 'AdminAuditPage'),
  effective: parseSchema<Effective>(schemas, 'AdminEffective'),
  revision: parseSchema<Schemas['AdminRevision']>(schemas, 'AdminRevision'),
  role: parseSchema<Role>(schemas, 'AdminRole'),
  roles: parseSchema<Role[]>(schemas, 'AdminRole', true),
};

/** `*` matches every value of a scope dimension; all three dimensions must match. */
export const anyScope: Scope = { school: '*', group: '*', module: '*' };

export type AuditQuery = Pick<
  NonNullable<operations['listPlatformOperations']['parameters']['query']>,
  'actor' | 'action' | 'from' | 'result' | 'sources' | 'target' | 'until'
>;

/**
 * Roles, grants and the combined operation log of platform administration.
 * Platform administrators hold every capability; roles grant others a set of
 * capabilities within a school, group and module scope.
 */
export class AccessAdmin {
  constructor(private readonly http: Http) {}

  /** Roles are immutable: changing capabilities means creating a role with a new ID. */
  createRole(body: RoleInput, key: string) {
    return this.http.json('/api/v1/platform/admin/roles', parse.role, { method: 'POST', body, key });
  }

  effective(subject: string, signal?: AbortSignal) {
    return this.http.json(`/api/v1/platform/admin/administrators/${segment(subject)}/effective`, parse.effective, { signal });
  }

  grant(subject: string, body: Mutation, key: string) {
    return this.http.json(`/api/v1/platform/admin/administrators/${segment(subject)}/grants`, parse.revision, { method: 'PUT', body, key });
  }

  operations(query: AuditQuery, cursor: string, signal?: AbortSignal) {
    const { sources, ...rest } = query;
    return this.http.json('/api/v1/platform/admin/operations', parse.audit, {
      query: { ...rest, sources: sources?.length ? sources.join(',') : undefined, cursor: cursor || undefined, limit: 50 },
      signal,
    });
  }

  revoke(subject: string, body: Mutation, key: string) {
    return this.http.json(`/api/v1/platform/admin/administrators/${segment(subject)}/grants`, parse.revision, { method: 'DELETE', body, key });
  }

  roleCapabilities(signal?: AbortSignal) {
    return this.http.json('/api/v1/platform/admin/role-capabilities', stringList, { signal });
  }

  templates(signal?: AbortSignal) {
    return this.http.json('/api/v1/platform/admin/role-templates', parse.roles, { signal });
  }
}

export function useAccessAdmin() {
  return new AccessAdmin(useHttp());
}
