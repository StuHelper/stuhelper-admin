import type { components } from '#/api/storage.gen';

import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/storage.openapi.json';

export type TransferPolicy = components['schemas']['TransferPolicy'];
export type TransferPolicyLimits = components['schemas']['TransferPolicyLimits'];
export type TransferPolicyStatus = components['schemas']['TransferPolicyStatus'];

const path = '/api/v1/storage/operations/transfer-policy';
const schemas = contract.components.schemas;
const parseStatus = schemaOf<TransferPolicyStatus>(schemas, 'TransferPolicyStatus');

export function useStorageTransferPolicyApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseStatus, { signal }),
    put: (body: TransferPolicy, key: string) => http.json(path, parseStatus, { method: 'PUT', body, key }),
  };
}
