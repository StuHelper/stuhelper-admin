import type { components } from '#/api/media.gen';

import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/media.openapi.json';

export type OperationalPolicy = components['schemas']['OperationalPolicy'];
type OperationalPolicyView = components['schemas']['OperationalPolicyView'];
export type QuotaName = keyof OperationalPolicyView['limits'];
export type LifecyclePolicy = components['schemas']['LifecyclePolicy'];

const path = '/api/v1/media/admin/policy';
const schemas = contract.components.schemas;
const parsePolicy = schemaOf<OperationalPolicy>(schemas, 'OperationalPolicy');
const parseView = schemaOf<OperationalPolicyView>(schemas, 'OperationalPolicyView');
const parseLifecycle = schemaOf<LifecyclePolicy>(schemas, 'LifecyclePolicy');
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
  const path = '/api/v1/media/admin/lifecycle-policy';
  return {
    get: (signal: AbortSignal) => http.json(path, parseLifecycle, { signal }),
    put: (body: LifecyclePolicy, key: string) => http.json(path, parseLifecycle, { method: 'PUT', body, key }),
  };
}
