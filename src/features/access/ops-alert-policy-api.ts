import type { components } from '@stuhelper/sdk/generated/platform-admin';

import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

import { platform_adminSchemas } from '#/shared/api/schemas/platform-admin';

export type OpsAlertPolicy = components['schemas']['OpsAlertPolicy'];
export type OpsAlertPolicyReceipt = components['schemas']['OpsAlertPolicyReceipt'];
export type OpsAlertPolicyStatus = components['schemas']['OpsAlertPolicyStatus'];
export type OpsAlertPolicyWrite = components['schemas']['OpsAlertPolicyWrite'];

const path = '/api/v1/platform/admin/ops-alert-policy';
const schemas = platform_adminSchemas;
const parseStatus = parseSchema<OpsAlertPolicyStatus>(schemas, 'OpsAlertPolicyStatus');
const parseWrite = parseSchema<OpsAlertPolicyWrite>(schemas, 'OpsAlertPolicyWrite');
export const opsAlertCooldownBounds = { minimum: 60, maximum: 86_400 } as const;

export function useOpsAlertPolicyApi() {
  const http = useHttp();
  return {
    get: (signal: AbortSignal) => http.json(path, parseStatus, { signal }),
    put: (body: OpsAlertPolicyWrite, key: string) => http.json(path, parseWrite, { method: 'PUT', body, key }),
  };
}
