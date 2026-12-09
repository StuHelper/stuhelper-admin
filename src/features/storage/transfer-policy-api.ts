import type { components } from '@stuhelper/sdk/generated/storage';

import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { storageSchemas } from '#/shared/api/schemas/storage';

export type TransferPolicy = components['schemas']['TransferPolicy'];
export type TransferPolicyLimits = components['schemas']['TransferPolicyLimits'];
export type TransferPolicyStatus = components['schemas']['TransferPolicyStatus'];

const path = '/api/v1/storage/operations/transfer-policy';
const schemas = storageSchemas;
const parseStatus = parseSchema<TransferPolicyStatus>(schemas, 'TransferPolicyStatus');

export function useStorageTransferPolicyApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseStatus, { signal }),
    put: (body: TransferPolicy, key: string) => http.json(path, parseStatus, { method: 'PUT', body, key }),
  };
}
