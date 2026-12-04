import type { UploadPolicy } from '../features/resources/policy-api';

import contract from '../../../../contracts/resources.openapi.json';
import { schemaOf } from '../shared/api/schema';

const parsePolicy = schemaOf<UploadPolicy>(contract.components.schemas, 'UploadPolicy');

export function createDemoResourcePolicyHandler(csrfToken: string) {
  const limits = {
    allowed_types: ['application/pdf', 'application/zip', 'image/jpeg', 'image/png', 'text/plain'],
    max_file_size: 1_073_741_824,
    max_package_bytes: 2_147_483_648,
    max_package_files: 100,
    max_package_parts: 100,
  };
  let current: UploadPolicy = {
    revision: 0,
    allowed_types: ['application/pdf', 'image/png', 'text/plain'],
    max_file_size: 200_000_000,
    max_package_bytes: 1_000_000_000,
    max_package_files: 100,
    max_package_parts: 20,
    package_ttl_seconds: 900,
  };
  const replays = new Map<string, { body: string; receipt: UploadPolicy }>();
  function reject(code: string, status: number) {
    return Response.json({ code }, { status });
  }

  return (url: URL, method: string, init?: RequestInit) => {
    if (url.pathname !== '/api/v1/resources/admin/policy') return undefined;
    if (method === 'GET') return Response.json({ ...current, limits });
    if (method !== 'PUT') return reject('not_found', 404);

    const headers = new Headers(init?.headers);
    if (headers.get('X-CSRF-Token') !== csrfToken || headers.get('Origin') !== url.origin) {
      return reject('forbidden', 403);
    }
    const key = headers.get('Idempotency-Key');
    const body = init?.body;
    if (!key || typeof body !== 'string') return reject('invalid_input', 400);
    const old = replays.get(key);
    if (old) return old.body === body ? Response.json(old.receipt) : reject('conflict', 409);

    let input: UploadPolicy;
    try {
      input = parsePolicy(JSON.parse(body));
    } catch {
      return reject('invalid_input', 400);
    }
    if (input.revision !== current.revision) return reject('conflict', 409);
    if (
      input.max_file_size > limits.max_file_size
      || input.max_package_bytes > limits.max_package_bytes
      || input.max_package_files > limits.max_package_files
      || input.max_package_parts > limits.max_package_parts
      || input.max_file_size > input.max_package_bytes
      || !input.allowed_types.every((type) => limits.allowed_types.includes(type))
    ) return reject('invalid_input', 400);

    current = { ...input, revision: input.revision + 1 };
    replays.set(key, { body, receipt: current });
    return Response.json(current);
  };
}
