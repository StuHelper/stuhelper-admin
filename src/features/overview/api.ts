import type { components } from '@stuhelper/sdk/generated/platform';
import type { components as SessionComponents } from '@stuhelper/sdk/generated/session';
import type { Http } from '#/shared/api/http';

import { platformSchemas } from '#/shared/api/schemas/platform';
import { sessionSchemas } from '#/shared/api/schemas/session';
import { parseSchema } from '#/shared/api/validate';

export type Capabilities = components['schemas']['Capabilities'];
export type ModuleStatus = components['schemas']['ModuleStatus'];
export type AdminOverview = SessionComponents['schemas']['AdminOverview'];
export type AdminUserOverview = SessionComponents['schemas']['AdminUserOverview'];

export const parseCapabilities = parseSchema<Capabilities>(platformSchemas, 'Capabilities');
export const parseModules = parseSchema<ModuleStatus[]>(platformSchemas, 'ModuleStatus', true);
export const parseAdminOverview = parseSchema<AdminOverview>(sessionSchemas, 'AdminOverview');
export const parseAdminUserOverview = parseSchema<AdminUserOverview>(
  sessionSchemas,
  'AdminUserOverview',
);

export const getCapabilities = (http: Http, signal?: AbortSignal) =>
  http.json('/api/v1/system/capabilities', parseCapabilities, { signal, timeout: 5000 });

export const getModules = (http: Http, signal?: AbortSignal) =>
  http.json('/api/v1/admin/modules', parseModules, { signal, timeout: 5000 });

export const getAdminOverview = (http: Http, schoolId?: string, signal?: AbortSignal) =>
  http.json('/api/v1/admin/overview', parseAdminOverview, {
    query: schoolId ? { school_id: schoolId } : undefined,
    signal,
    timeout: 10_000,
  });

export const getAdminUserOverview = (
  http: Http,
  principal: string,
  schoolId?: string,
  signal?: AbortSignal,
) =>
  http.json(
    `/api/v1/admin/users/${encodeURIComponent(principal)}/overview`,
    parseAdminUserOverview,
    {
      query: schoolId ? { school_id: schoolId } : undefined,
      signal,
      timeout: 10_000,
    },
  );
