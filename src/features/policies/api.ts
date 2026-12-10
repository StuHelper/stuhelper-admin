import type { components } from '@stuhelper/sdk/generated/platform-policy';
import type { Http } from '#/shared/api/http';

import { segment } from '#/shared/api/http';
import { platform_policySchemas } from '#/shared/api/schemas/platform-policy';
import { parseSchema } from '#/shared/api/validate';
import { useHttp } from '#/shared/session';

export type PolicyDescriptor = components['schemas']['Descriptor'];
export type PolicyEntry = components['schemas']['Policy'];
export type PolicyRevision = components['schemas']['Revision'];
export type UpdatePolicyPayload = components['schemas']['UpdatePolicy'];
export type RollbackPolicyPayload = components['schemas']['RollbackPolicy'];

const parseDescriptors = parseSchema<PolicyDescriptor[]>(
  platform_policySchemas,
  'Descriptor',
  true,
);
const parsePolicies = parseSchema<PolicyEntry[]>(platform_policySchemas, 'Policy', true);
const parsePolicy = parseSchema<PolicyEntry>(platform_policySchemas, 'Policy');
const parseRevisions = parseSchema<PolicyRevision[]>(platform_policySchemas, 'Revision', true);

export class PolicyCenterApi {
  constructor(
    private readonly http: Http,
    private readonly schoolHttp: Http = http,
  ) {}

  private client(schoolId?: string): Http {
    return schoolId ? this.schoolHttp : this.http;
  }

  listSchema(schoolId?: string, signal?: AbortSignal) {
    return this.client(schoolId).json('/api/v1/platform/admin/policies/schema', parseDescriptors, {
      query: schoolId ? { school_id: schoolId } : undefined,
      signal,
    });
  }

  listPolicies(schoolId?: string, signal?: AbortSignal) {
    return this.client(schoolId).json('/api/v1/platform/admin/policies', parsePolicies, {
      query: schoolId ? { school_id: schoolId } : undefined,
      signal,
    });
  }

  updatePolicy(
    key: string,
    payload: UpdatePolicyPayload,
    idempotencyKey: string,
    schoolId?: string,
  ) {
    return this.client(schoolId).json(
      `/api/v1/platform/admin/policies/${segment(key)}`,
      parsePolicy,
      {
        method: 'PUT',
        body: payload,
        key: idempotencyKey,
        query: schoolId ? { school_id: schoolId } : undefined,
      },
    );
  }

  listRevisions(key: string, schoolId?: string, beforeRevision?: number, signal?: AbortSignal) {
    return this.client(schoolId).json(
      `/api/v1/platform/admin/policies/${segment(key)}/revisions`,
      parseRevisions,
      {
        query: {
          school_id: schoolId || undefined,
          before_revision: beforeRevision,
          limit: 50,
        },
        signal,
      },
    );
  }

  rollbackPolicy(
    key: string,
    payload: RollbackPolicyPayload,
    idempotencyKey: string,
    schoolId?: string,
  ) {
    return this.client(schoolId).json(
      `/api/v1/platform/admin/policies/${segment(key)}/rollback`,
      parsePolicy,
      {
        method: 'POST',
        body: payload,
        key: idempotencyKey,
        query: schoolId ? { school_id: schoolId } : undefined,
      },
    );
  }
}

export function usePolicyCenterApi(scopeSource?: () => string | null | undefined) {
  return new PolicyCenterApi(useHttp(), useHttp(false, { schoolScoped: true, scopeSource }));
}

export type DurationUnit = 's' | 'min' | 'h' | 'd';
export type ByteUnit = 'B' | 'KiB' | 'MiB' | 'GiB';

export const DURATION_FACTORS: Record<DurationUnit, number> = {
  s: 1,
  min: 60,
  h: 3600,
  d: 86_400,
};

export const BYTE_FACTORS: Record<ByteUnit, number> = {
  B: 1,
  KiB: 1024,
  MiB: 1024 * 1024,
  GiB: 1024 * 1024 * 1024,
};

export function pickDurationUnit(seconds: number): DurationUnit {
  if (seconds > 0 && seconds % 86_400 === 0) return 'd';
  if (seconds > 0 && seconds % 3600 === 0) return 'h';
  if (seconds > 0 && seconds % 60 === 0) return 'min';
  return 's';
}

export function pickByteUnit(bytes: number): ByteUnit {
  if (bytes > 0 && bytes % BYTE_FACTORS.GiB === 0) return 'GiB';
  if (bytes > 0 && bytes % BYTE_FACTORS.MiB === 0) return 'MiB';
  if (bytes > 0 && bytes % BYTE_FACTORS.KiB === 0) return 'KiB';
  return 'B';
}

export function validateAuditReason(reason: string): boolean {
  const trimmed = reason.trim();
  if ([...trimmed].filter((c) => !/\s/.test(c)).length < 4) return false;
  if (new TextEncoder().encode(reason).length > 512) return false;
  return ![...reason].some((c) => {
    const code = c.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  });
}

export function formatPolicyValue(value: unknown, valueType: PolicyDescriptor['value_type']): string {
  if (value === null || value === undefined) return '';
  if (valueType === 'int_array' && Array.isArray(value)) return value.join(', ');
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}
