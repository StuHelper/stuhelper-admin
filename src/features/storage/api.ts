import type { components } from '@stuhelper/sdk/generated/storage';

import { createStorageDomain } from '@stuhelper/sdk/domains/storage';
import { ApiError } from '@stuhelper/sdk/errors';
import { unwrapApiResponse } from '@stuhelper/sdk/transport';
import { createBrowserTransport, sessionFetch } from '@stuhelper/sdk/transport/browser';

export type Operations = components['schemas']['Operations'];
export type InstanceHealth = components['schemas']['InstanceHealth'];
export type JobFailure = components['schemas']['JobFailure'];
export type InstanceCommand = components['schemas']['InstanceCommand'];
export type Operation =
  | { body: InstanceCommand; id: string; key: string; kind: 'instance'; }
  | { generation: number; id: string; key: string; kind: 'job'; objectId: string; };

type ErrorCode = 'conflict' | 'forbidden' | 'incompatible' | 'invalid' | 'network' | 'unauthenticated' | 'unavailable';
export class StorageError extends ApiError {
  declare readonly code: ErrorCode;

  constructor(code: ErrorCode, uncertain = false, problem?: ApiError) {
    super(code, uncertain, problem?.status, problem?.operationId, problem?.retryAfter, problem?.retryAt, problem?.details);
  }
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new StorageError('incompatible');
  return value as Record<string, unknown>; // An object is established above; every consumed field is validated below.
}
function text(value: unknown, maximum = 256): string {
  if (typeof value !== 'string' || value.length > maximum) throw new StorageError('incompatible');
  return value;
}
function integer(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) throw new StorageError('incompatible');
  return value;
}
function date(value: unknown): string {
  const result = text(value);
  if (!/(?:Z|[+-]\d\d:\d\d)$/.test(result) || !Number.isFinite(Date.parse(result))) throw new StorageError('incompatible');
  return result;
}
function list<T>(value: unknown, parse: (item: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > 100) throw new StorageError('incompatible');
  return value.map((item: unknown) => parse(item));
}
function instance(value: unknown): InstanceHealth {
  const v = record(value);
  let consent: InstanceHealth['trust_consent'];
  if (v.trust_consent !== undefined) {
    const c = record(v.trust_consent);
    const source = c.source;
    if (source !== 'owner_session' && source !== 'confirmed_by_owner') throw new StorageError('incompatible');
    const classes = list(c.classes, (k) => {
      if (k !== 'quarantine' && k !== 'restricted') throw new StorageError('incompatible');
      return k;
    });
    consent = { scope: text(c.scope), until: date(c.until), recorded_at: date(c.recorded_at), source, classes };
  }
  if ((v.trusted !== undefined && typeof v.trusted !== 'boolean') || (v.capacity_warning !== undefined && typeof v.capacity_warning !== 'boolean')) throw new StorageError('incompatible');
  const alert = v.alert_percent === undefined ? undefined : integer(v.alert_percent);
  const hardLimit = v.fallback_limit_bytes === undefined ? undefined : integer(v.fallback_limit_bytes);
  if ((alert === undefined) !== (hardLimit === undefined) ||
    (alert !== undefined && (v.adapter !== 'cos' || alert < 1 || alert > 100 || !hardLimit))) {
    throw new StorageError('incompatible');
  }
  return { adapter: v.adapter === undefined ? undefined : text(v.adapter), account_hint: v.account_hint === undefined ? undefined : text(v.account_hint,128),
    ...(alert === undefined ? {} : { alert_percent: alert, fallback_limit_bytes: hardLimit }),
    trusted: v.trusted, capacity_warning: v.capacity_warning, trust_consent: consent, id: text(v.id), state: text(v.state), reason: text(v.reason), revision: integer(v.revision), limit_bytes: integer(v.limit_bytes), used_bytes: integer(v.used_bytes), reserved_bytes: integer(v.reserved_bytes), available_bytes: integer(v.available_bytes), authorization_expires_at: date(v.authorization_expires_at), quota_expires_at: date(v.quota_expires_at) };
}
function job(value: unknown): JobFailure {
  const v = record(value);
  return { id: text(v.id), object_id: text(v.object_id), ...(v.replica_id === undefined ? {} : { replica_id: text(v.replica_id) }), kind: text(v.kind), state: text(v.state), generation: integer(v.generation), attempts: integer(v.attempts), error_code: text(v.error_code), next_attempt: date(v.next_attempt) };
}
export function parseOperations(value: unknown): Operations {
  const v = record(value); const jobs = record(v.jobs); const totals = record(v.object_totals);
  const intake = v.intake === undefined ? [] : list(v.intake, (entry) => {
    const row = record(entry);
    const mode = row.mode;
    if (mode !== 'paused' && mode !== 'bhpan' && mode !== 'mixed' && mode !== 'cos_only') throw new StorageError('incompatible');
    return { scope: text(row.scope), class: text(row.class), mode, contribution_accounts: integer(row.contribution_accounts), max_file_bytes: integer(row.max_file_bytes), reason: row.reason === undefined ? undefined : text(row.reason) } satisfies NonNullable<Operations['intake']>[number];
  });
  return { ...(v.intake === undefined ? {} : { intake }),
    generated_at: date(v.generated_at), instances: list(v.instances, instance), failures: list(v.failures, job),
    objects: list(v.objects, (value) => { const o = record(value); return { id: text(o.id), state: text(o.state), healthy: integer(o.healthy), desired: integer(o.desired), missing: integer(o.missing), reason: text(o.reason) }; }),
    object_totals: { pending: integer(totals.pending), ready: integer(totals.ready), degraded: integer(totals.degraded), unavailable: integer(totals.unavailable), deleting: integer(totals.deleting) },
    jobs: { pending: integer(jobs.pending), running: integer(jobs.running), blocked: integer(jobs.blocked) },
    next_cursor: text(v.next_cursor), failures_next_cursor: text(v.failures_next_cursor),
  };
}

function storageFailure(error: unknown, write: boolean): never {
  if (!(error instanceof ApiError)) throw new StorageError('network', write);
  if (error.status === 401) throw new StorageError('unauthenticated', false, error);
  if (error.status === 403) throw new StorageError('forbidden', false, error);
  if (error.status === 409 || error.status === 404) throw new StorageError('conflict', false, error);
  if (error.status === 400) throw new StorageError('invalid', false, error);
  if (error.code === 'incompatible' || error.code === 'write_response_unrecognized' ||
    (error.status !== undefined && error.status >= 200 && error.status < 300)) {
    throw new StorageError('incompatible', write, error);
  }
  const code = ['network', 'timeout', 'cancelled'].includes(error.code) ? 'network' : 'unavailable';
  throw new StorageError(code, error.uncertain, error);
}

export function storageAPI(fetcher: typeof fetch = sessionFetch) {
  const { storage } = createStorageDomain({
    transport: createBrowserTransport(fetcher),
    defaultHeaders: () => ({ Accept: 'application/json' }),
  });
  return {
    async read(signal: AbortSignal, after = '', failuresAfter = ''): Promise<Operations> {
      try {
        const result = await storage.GET('/api/v1/storage/operations', {
          signal,
          params: { query: { limit: 25, after, failures_after: failuresAfter, include: 'fallback_capacity' } },
        });
        return parseOperations(unwrapApiResponse(result));
      } catch (error) {
        storageFailure(error, false);
      }
    },
    async execute(operation: Operation, signal: AbortSignal): Promise<void> {
      const header = { 'Idempotency-Key': operation.key };
      try {
        if (operation.kind === 'instance') {
          const result = await storage.POST('/api/v1/storage/operations/instances/{id}/commands', {
            signal, params: { header, path: { id: operation.id } }, body: operation.body,
          });
          instance(unwrapApiResponse(result, { write: true }));
        } else {
          const result = await storage.POST('/api/v1/storage/operations/objects/{object_id}/jobs/{job_id}/retry', {
            signal, params: { header, path: { object_id: operation.objectId, job_id: operation.id } },
            body: { generation: operation.generation },
          });
          job(unwrapApiResponse(result, { write: true }));
        }
      } catch (error) {
        storageFailure(error, true);
      }
    },
  };
}
