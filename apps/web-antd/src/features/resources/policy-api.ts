import type { components } from '#/api/resources.gen';

import { segment } from '#/shared/api/http';
import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/resources.openapi.json';

export type UploadPolicy = components['schemas']['UploadPolicy'];
export type UploadPolicyView = components['schemas']['UploadPolicyView'];
export type UploadPurposeUpdate = components['schemas']['UploadPurposeUpdate'];
export type UploadPurposeView = components['schemas']['UploadPurposeView'];
export type UploadPurposeViewList = components['schemas']['UploadPurposeViewList'];

const path = '/api/v1/resources/admin/policy';
const purposesPath = '/api/v1/resources/admin/upload-purposes';
const schemas = contract.components.schemas;
const parsePolicy = schemaOf<UploadPolicy>(schemas, 'UploadPolicy');
const parseView = schemaOf<UploadPolicyView>(schemas, 'UploadPolicyView');
const parsePurpose = schemaOf<UploadPurposeView>(schemas, 'UploadPurposeView');
const parsePurposeList = schemaOf<UploadPurposeViewList>(schemas, 'UploadPurposeViewList');
export const policyBounds = schemas.UploadPolicy.properties;

export function useResourcePolicyApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseView, { signal }),
    put: (body: UploadPolicy, key: string) => http.json(path, parsePolicy, { method: 'PUT', body, key }),
  };
}

export function useResourceUploadPurposeApi() {
  const http = useHttp();
  return {
    list: (signal: AbortSignal) => http.json(purposesPath, parsePurposeList, { signal }),
    put: (schoolId: string, access: UploadPurposeView['access'], body: UploadPurposeUpdate, key: string) =>
      http.json(`${purposesPath}/${segment(schoolId)}/${segment(access)}`, parsePurpose, {
        method: 'PUT',
        body,
        key,
      }),
  };
}
