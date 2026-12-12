import type { components } from '@stuhelper/sdk/generated/resources';

import { segment } from '#/shared/api/http';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { resourcesSchemas } from '#/shared/api/schemas/resources';

export type UploadPolicy = components['schemas']['UploadPolicy'];
export type UploadPolicyView = components['schemas']['UploadPolicyView'];
export type UploadPurposeUpdate = components['schemas']['UploadPurposeUpdate'];
export type UploadPurposeView = components['schemas']['UploadPurposeView'];
export type UploadPurposeViewList = components['schemas']['UploadPurposeViewList'];

const path = '/api/v1/resources/admin/policy';
const purposesPath = '/api/v1/resources/admin/upload-purposes';
const schemas = resourcesSchemas;
const parsePolicy = parseSchema<UploadPolicy>(schemas, 'UploadPolicy');
const parseView = parseSchema<UploadPolicyView>(schemas, 'UploadPolicyView');
const parsePurpose = parseSchema<UploadPurposeView>(schemas, 'UploadPurposeView');
const parsePurposeList = parseSchema<UploadPurposeViewList>(schemas, 'UploadPurposeViewList');
export const policyBounds = {
  max_file_size: { minimum: 1, maximum: 1_073_741_824 },
  max_package_bytes: { minimum: 1, maximum: 4_294_967_296 },
  max_package_files: { minimum: 1, maximum: 100 },
  max_package_parts: { minimum: 1, maximum: 100 },
  package_ttl_seconds: { minimum: 60, maximum: 3600 },
  allowed_types: { minItems: 1, maxItems: 100 },
} as const;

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
