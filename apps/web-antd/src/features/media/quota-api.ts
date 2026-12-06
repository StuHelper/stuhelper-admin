import type { components } from '#/api/media.gen';

import { segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/media.openapi.json';

export type OperationalPolicy = components['schemas']['OperationalPolicy'];
type OperationalPolicyView = components['schemas']['OperationalPolicyView'];
export type QuotaName = keyof OperationalPolicyView['limits'];
export type LifecyclePolicy = components['schemas']['LifecyclePolicy'];
export type PurposePolicy = components['schemas']['PurposePolicy'];
export type PurposePolicyView = components['schemas']['PurposePolicyView'];
export type PurposePolicyViewList = components['schemas']['PurposePolicyViewList'];

const path = '/api/v1/media/admin/policy';
const purposesPath = '/api/v1/media/admin/upload-purposes';
const schemas = contract.components.schemas;
const parsePolicy = schemaOf<OperationalPolicy>(schemas, 'OperationalPolicy');
const parseView = schemaOf<OperationalPolicyView>(schemas, 'OperationalPolicyView');
const parseLifecycle = schemaOf<LifecyclePolicy>(schemas, 'LifecyclePolicy');
const parsePurposeView = schemaOf<PurposePolicyView>(schemas, 'PurposePolicyView');
const parsePurposeList = schemaOf<PurposePolicyViewList>(schemas, 'PurposePolicyViewList');
export const lifecycleBounds = schemas.LifecyclePolicy.properties;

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
