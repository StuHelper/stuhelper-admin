import { expect, it } from 'vitest';

import { createDemoResourcePolicyHandler } from './resourcePolicy';

const endpoint = new URL('https://admin.example.invalid/api/v1/resources/admin/policy');

it('serves a resource policy and records only a valid current revision once', async () => {
  const csrf = 'demo-csrf';
  const handle = createDemoResourcePolicyHandler(csrf);
  const { limits, ...original } = await handle(endpoint, 'GET')!.json();
  const draft = { ...original, max_file_size: limits.max_file_size / 2 };
  const put = (body: Record<string, unknown>, key: string, authorized = true) =>
    handle(endpoint, 'PUT', {
      body: JSON.stringify(body),
      headers: {
        'Idempotency-Key': key,
        'X-CSRF-Token': authorized ? csrf : '',
        Origin: endpoint.origin,
      },
    });

  expect(put(draft, 'one', false)?.status).toBe(403);
  expect(put({ ...draft, reason: 'extra field' }, 'one')?.status).toBe(400);
  const saved = await put(draft, 'one')!.json();
  expect(saved).toEqual({ ...draft, revision: 1 });
  expect(await put(draft, 'one')!.json()).toEqual(saved);
  expect(put(draft, 'two')?.status).toBe(409);
  expect(await handle(endpoint, 'GET')!.json()).toEqual({ ...saved, limits });
});
