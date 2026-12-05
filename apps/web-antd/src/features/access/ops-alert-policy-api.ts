import type { components } from '#/api/platform-admin.gen';

import { schemaOf } from '#/shared/api/schema';
import { useHttp } from '#/shared/session';

import contract from '../../../../../contracts/platform-admin.openapi.json';

export type OpsAlertPolicy = components['schemas']['OpsAlertPolicy'];
export type OpsAlertPolicyReceipt = components['schemas']['OpsAlertPolicyReceipt'];
export type OpsAlertPolicyStatus = components['schemas']['OpsAlertPolicyStatus'];
export type OpsAlertPolicyWrite = components['schemas']['OpsAlertPolicyWrite'];

const path = '/api/v1/platform/admin/ops-alert-policy';
const schemas = contract.components.schemas;
const parseStatus = schemaOf<OpsAlertPolicyStatus>(schemas, 'OpsAlertPolicyStatus');
const parseWrite = schemaOf<OpsAlertPolicyWrite>(schemas, 'OpsAlertPolicyWrite');
export const opsAlertCooldownBounds = schemas.OpsAlertPolicyWrite.properties.cooldown_seconds;

export function useOpsAlertPolicyApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseStatus, { signal }),
    put: (body: OpsAlertPolicyWrite, key: string) => http.json(path, parseWrite, { method: 'PUT', body, key }),
  };
}
