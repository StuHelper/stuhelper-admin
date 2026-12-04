import type { components } from '#/api/resources.gen';

import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/resources.openapi.json';

export type UploadPolicy = components['schemas']['UploadPolicy'];
export type UploadPolicyView = components['schemas']['UploadPolicyView'];

const path = '/api/v1/resources/admin/policy';
const schemas = contract.components.schemas;
const parsePolicy = schemaOf<UploadPolicy>(schemas, 'UploadPolicy');
const parseView = schemaOf<UploadPolicyView>(schemas, 'UploadPolicyView');
export const policyBounds = schemas.UploadPolicy.properties;

export function useResourcePolicyApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseView, { signal }),
    put: (body: UploadPolicy, key: string) => http.json(path, parsePolicy, { method: 'PUT', body, key }),
  };
}
