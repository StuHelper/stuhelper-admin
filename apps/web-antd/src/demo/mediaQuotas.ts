import type { LifecyclePolicy, OperationalPolicy, QuotaName } from '../features/media/quota-api';

import contract from '../../../../contracts/media.openapi.json';
import { schemaOf } from '../shared/api/schema';

const parsePolicy = schemaOf<OperationalPolicy>(contract.components.schemas, 'OperationalPolicy');
const parseLifecycle = schemaOf<LifecyclePolicy>(contract.components.schemas, 'LifecyclePolicy');
const limits: Record<QuotaName, number> = {
  max_archive_bytes: 1024 * 1024 * 1024,
  max_archive_files: 100,
  max_files_per_owner: 500,
  max_open_uploads: 20,
  max_versions: 30,
};
const fields = Object.keys(limits) as QuotaName[];

export function createDemoMediaQuotaHandler(csrfToken: string) {
  let policy: OperationalPolicy = {
    revision: 1,
    max_archive_bytes: 250 * 1024 * 1024,
    max_archive_files: 25,
    max_files_per_owner: 300,
    max_open_uploads: 10,
    max_versions: 10,
  };
  let lifecycle: LifecyclePolicy = {
    revision: 1,
    upload_ttl_seconds: 900,
    unreferenced_ttl_seconds: 3600,
    pending_approval_ttl_seconds: 86_400,
  };
  const replays = new Map<string, { body: string; result: LifecyclePolicy | OperationalPolicy }>();
  const reject = (code: string, status: number) => Response.json({ code }, { status });

  return (url: URL, method: string, init?: RequestInit) => {
    const isLifecycle = url.pathname === '/api/v1/media/admin/lifecycle-policy';
    if (!isLifecycle && url.pathname !== '/api/v1/media/admin/policy') return;
    if (method === 'GET') return Response.json(isLifecycle ? lifecycle : { policy, limits });
    if (method !== 'PUT') return reject('not_found', 404);

    const headers = new Headers(init?.headers);
    if (headers.get('X-CSRF-Token') !== csrfToken || headers.get('Origin') !== url.origin) {
      return reject('forbidden', 403);
    }
    const key = headers.get('Idempotency-Key');
    const body = init?.body;
    if (!key || typeof body !== 'string') return reject('invalid_input', 400);
    const replay = url.pathname + ':' + key;
    const previous = replays.get(replay);
    if (previous) return previous.body === body ? Response.json(previous.result) : reject('conflict', 409);

    let result: LifecyclePolicy | OperationalPolicy;
    try {
      const value: unknown = JSON.parse(body);
      if (isLifecycle) {
        const input = parseLifecycle(value);
        if (input.revision !== lifecycle.revision) return reject('conflict', 409);
        if (input.upload_ttl_seconds > input.unreferenced_ttl_seconds
          || input.unreferenced_ttl_seconds > input.pending_approval_ttl_seconds) return reject('invalid_input', 400);
        lifecycle = { ...input, revision: lifecycle.revision + 1 };
        result = lifecycle;
      } else {
        const input = parsePolicy(value);
        if (input.revision !== policy.revision) return reject('conflict', 409);
        if (fields.some((name) => input[name] > limits[name])) return reject('invalid_input', 400);
        policy = { ...input, revision: policy.revision + 1 };
        result = policy;
      }
    } catch {
      return reject('invalid_input', 400);
    }
    replays.set(replay, { body, result });
    return Response.json(result);
  };
}
