import type { components } from '@stuhelper/sdk/generated/media';

import { segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { mediaSchemas } from '#/shared/api/schemas/media';

export type OperationalPolicy = components['schemas']['OperationalPolicy'];
type OperationalPolicyView = components['schemas']['OperationalPolicyView'];
export type QuotaName = keyof OperationalPolicyView['limits'];
export type LifecyclePolicy = components['schemas']['LifecyclePolicy'];
export type PurposePolicy = components['schemas']['PurposePolicy'];
export type PurposePolicyView = components['schemas']['PurposePolicyView'];
export type PurposePolicyViewList = components['schemas']['PurposePolicyViewList'];

const path = '/api/v1/media/admin/policy';
const purposesPath = '/api/v1/media/admin/upload-purposes';
const schemas = mediaSchemas;
const parsePolicy = parseSchema<OperationalPolicy>(schemas, 'OperationalPolicy');
const parseView = parseSchema<OperationalPolicyView>(schemas, 'OperationalPolicyView');
const parseLifecycle = parseSchema<LifecyclePolicy>(schemas, 'LifecyclePolicy');
const parsePurposeView = parseSchema<PurposePolicyView>(schemas, 'PurposePolicyView');
const parsePurposeList = parseSchema<PurposePolicyViewList>(schemas, 'PurposePolicyViewList');
export const lifecycleBounds = {
  upload_ttl_seconds: { minimum: 60, maximum: 86_400 },
  unreferenced_ttl_seconds: { minimum: 60, maximum: 86_400 },
  pending_approval_ttl_seconds: { minimum: 60, maximum: 86_400 },
} as const;

export function useMediaQuotaApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseView, { signal }),
    put: (body: OperationalPolicy, key: string) => http.json(path, parsePolicy, { method: 'PUT', body, key }),
  };
}

export function useMediaLifecycleApi() {
  const http = useHttp();
  const lifecyclePath = '/api/v1/media/admin/lifecycle-policy';
  return {
    get: (signal: AbortSignal) => http.json(lifecyclePath, parseLifecycle, { signal }),
    put: (body: LifecyclePolicy, key: string) => http.json(lifecyclePath, parseLifecycle, { method: 'PUT', body, key }),
  };
}

export function useMediaPurposePolicyApi() {
  const http = useHttp();
  return {
    list: (signal: AbortSignal) => http.json(purposesPath, parsePurposeList, { signal }),
    put: (purpose: string, body: PurposePolicy, key: string) =>
      http.json(`${purposesPath}/${segment(purpose)}`, parsePurposeView, { method: 'PUT', body, key }),
  };
}
