import type { UploadPolicy, UploadPurposeUpdate, UploadPurposeView } from '../features/resources/policy-api';

import contract from '../../../../contracts/resources.openapi.json';
import { schemaOf } from '../shared/api/schema';

const parsePolicy = schemaOf<UploadPolicy>(contract.components.schemas, 'UploadPolicy');
const parsePurposeUpdate = schemaOf<UploadPurposeUpdate>(contract.components.schemas, 'UploadPurposeUpdate');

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
  let purposes: UploadPurposeView[] = [
    {
      school_id: 'buaa',
      access: 'public',
      purpose: 'resources_buaa_public',
      revision: 0,
      candidates: ['resources_buaa_public', 'resources_buaa_public_alt'],
    },
    {
      school_id: 'buaa',
      access: 'restricted',
      purpose: 'resources_buaa_restricted',
      revision: 0,
      candidates: ['resources_buaa_restricted'],
    },
  ];
  const replays = new Map<string, { body: string; receipt: UploadPolicy | UploadPurposeView }>();
  function reject(code: string, status: number) {
    return Response.json({ code }, { status });
  }

  return (url: URL, method: string, init?: RequestInit) => {
    if (url.pathname === '/api/v1/resources/admin/upload-purposes' && method === 'GET') {
      return Response.json({ items: purposes });
    }
    const purposeMatch = /^\/api\/v1\/resources\/admin\/upload-purposes\/([^/]+)\/(public|restricted)$/.exec(url.pathname);
    if (purposeMatch) {
      if (method !== 'PUT') return reject('not_found', 404);
      const headers = new Headers(init?.headers);
      if (headers.get('X-CSRF-Token') !== csrfToken || headers.get('Origin') !== url.origin) {
        return reject('forbidden', 403);
      }
      const key = headers.get('Idempotency-Key');
      const body = init?.body;
      if (!key || typeof body !== 'string') return reject('invalid_input', 400);
      const replayKey = `${url.pathname}:${key}`;
      const old = replays.get(replayKey);
      if (old) return old.body === body ? Response.json(old.receipt) : reject('resources_conflict', 409);

      const schoolId = decodeURIComponent(purposeMatch[1] ?? '');
      const access = purposeMatch[2] as UploadPurposeView['access'];
      const target = purposes.find((item) => item.school_id === schoolId && item.access === access);
      if (!target) return reject('resources_not_found', 404);

      let input: UploadPurposeUpdate;
      try {
        input = parsePurposeUpdate(JSON.parse(body));
      } catch {
        return reject('invalid_input', 400);
      }
      if (input.revision !== target.revision) return reject('resources_conflict', 409);
      if (!target.candidates.includes(input.purpose)) return reject('invalid_input', 400);
      const updated: UploadPurposeView = { ...target, purpose: input.purpose, revision: target.revision + 1 };
      purposes = purposes.map((item) => (item.school_id === schoolId && item.access === access ? updated : item));
      replays.set(replayKey, { body, receipt: updated });
      return Response.json(updated);
    }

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
