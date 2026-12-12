import * as v from 'valibot';
import { describe, expect, it, vi } from 'vitest';

import { createAdminSdkClient } from '#/shared/session';
import { Http, queryString } from './http';
import { parseSchema } from '#/shared/api/validate';

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const anything = (value: unknown) => value;

describe('HTTP boundary', () => {
  it('allows an explicitly bounded large detail while preserving the default JSON limit', async () => {
    const body = JSON.stringify({ replies: Array.from({ length: 40 }, () => '<'.repeat(20_000)) }).replaceAll('<', String.raw`\u003c`);
    const client = new Http(async () => new Response(body));
    await expect(client.json('/api/v1/test', anything)).rejects.toMatchObject({ code: 'capacity_exceeded', uncertain: false });
    await expect(client.json('/api/v1/test', anything, { maxJsonBytes: 16 * 1024 * 1024 })).resolves.toHaveProperty('replies.length', 40);
    await expect(client.json('/api/v1/test', anything, { maxJsonBytes: 4 * 1024 * 1024 })).rejects.toMatchObject({ code: 'capacity_exceeded', uncertain: false });
  });

  it('rejects invalid JSON budgets before sending a request', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const client = new Http(fetcher);
    for (const maxJsonBytes of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 16 * 1024 * 1024 + 1]) {
      await expect(client.json('/api/v1/test', anything, { maxJsonBytes })).rejects.toMatchObject({ code: 'invalid_input', uncertain: false });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('calls the transport as a plain function with same-origin credentials and no redirects', async () => {
    const fetcher: typeof fetch = function (this: unknown, _input, init) {
      expect(this).toBeUndefined();
      expect(init?.credentials).toBe('same-origin');
      expect(init?.redirect).toBe('error');
      return Promise.resolve(json({ ok: true }));
    };
    await expect(
      new Http(fetcher).json('/api/v1/test', anything),
    ).resolves.toEqual({ ok: true });
  });

  it('rejects paths outside the API before sending anything', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(
      new Http(fetcher).json('https://example.invalid/api', anything),
    ).rejects.toMatchObject({ code: 'invalid_input' });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('keeps the server code, normalises module aliases and hides non-JSON error pages', async () => {
    const respond = (body: BodyInit, status: number) =>
      new Http(async () => new Response(body, { status }));
    await expect(
      respond(JSON.stringify({ code: 'school_credentials_rejected' }), 403).json(
        '/api/v1/x',
        anything,
      ),
    ).rejects.toMatchObject({ code: 'school_credentials_rejected', uncertain: false });
    await expect(
      respond(JSON.stringify({ code: 'permission_denied' }), 403).json(
        '/api/v1/x',
        anything,
      ),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      respond(
        JSON.stringify({ code: 'resources_permission_denied' }),
        403,
      ).json('/api/v1/x', anything),
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      respond('<html>proxy error</html>', 404).json('/api/v1/x', anything),
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      respond(JSON.stringify({ code: 'Not A Code!' }), 409).json(
        '/api/v1/x',
        anything,
      ),
    ).rejects.toMatchObject({ code: 'conflict' });
  });

  it('marks a write as uncertain after a lost response or a gateway failure, but not a read', async () => {
    const lost = new Http(async () => {
      throw new TypeError('connection reset');
    });
    await expect(
      lost.json('/api/v1/x', anything, { method: 'POST', body: {} }),
    ).rejects.toMatchObject({ code: 'network', uncertain: true });
    await expect(lost.json('/api/v1/x', anything)).rejects.toMatchObject({
      code: 'network',
      uncertain: false,
    });
    const gateway = new Http(
      async () => new Response('bad gateway', { status: 502 }),
    );
    await expect(
      gateway.json('/api/v1/x', anything, { method: 'PUT', body: {} }),
    ).rejects.toMatchObject({ code: 'unavailable', uncertain: true });
  });

  it('treats a failure with a recorded operation as a known outcome', async () => {
    const http = new Http(async () =>
      json(
        { code: 'dependency_unavailable', operation_id: 'a'.repeat(64) },
        503,
      ),
    );
    await expect(
      http.json('/api/v1/x', anything, { method: 'POST', body: {} }),
    ).rejects.toMatchObject({
      code: 'unavailable',
      uncertain: false,
      operationId: 'a'.repeat(64),
    });
  });

  it('reports account denial so private data can be cleared', async () => {
    const onDenied = vi.fn();
    const http = new Http(
      async () => new Response('expired', { status: 401 }),
      { onDenied },
    );
    await expect(http.json('/api/v1/x', anything)).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(onDenied).toHaveBeenCalledOnce();
  });

  it('rejects responses that do not match the contract schema', async () => {
    const parse = parseSchema<{ id: string }>(
      {
        Item: v.strictObject({ id: v.string() }),
      },
      'Item',
    );
    const http = new Http(async () => json({ id: 'x', secret: 'leak' }));
    await expect(http.json('/api/v1/x', parse)).rejects.toMatchObject({
      code: 'incompatible',
    });
  });

  it('distinguishes cancellation by the caller from a timeout', async () => {
    const hang: typeof fetch = (_input, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        ),
      );
    const controller = new AbortController();
    const cancelled = new Http(hang).json('/api/v1/x', anything, {
      signal: controller.signal,
    });
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
    await expect(
      new Http(hang).json('/api/v1/x', anything, { timeout: 5 }),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('enforces timeouts, cancellation and stream error classification while reading response bodies', async () => {
    const stalledBody = () =>
      new Response(new ReadableStream<Uint8Array>({ start() {} }), {
        headers: { 'Content-Type': 'application/json' },
      });
    await expect(
      new Http(async () => stalledBody()).json('/api/v1/x', anything, {
        timeout: 10,
      }),
    ).rejects.toMatchObject({ code: 'timeout', uncertain: false, status: 200 });

    await expect(
      new Http(async () => stalledBody()).blob('/api/v1/x', 1024, {
        timeout: 10,
      }),
    ).rejects.toMatchObject({ code: 'timeout', uncertain: false, status: 200 });

    const caller = new AbortController();
    const pendingJson = new Http(async () => stalledBody()).json(
      '/api/v1/x',
      anything,
      { signal: caller.signal, timeout: 5000 },
    );
    setTimeout(() => caller.abort(), 5);
    await expect(pendingJson).rejects.toMatchObject({
      code: 'cancelled',
      uncertain: false,
      status: 200,
    });

    const brokenBody = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull() {
            throw new TypeError('stream reset');
          },
        }),
      );
    await expect(
      new Http(async () => brokenBody()).json('/api/v1/x', anything, {
        method: 'POST',
        body: {},
      }),
    ).rejects.toMatchObject({ code: 'network', uncertain: true, status: 200 });
    await expect(
      new Http(async () => brokenBody()).blob('/api/v1/x', 1024),
    ).rejects.toMatchObject({ code: 'network', uncertain: false, status: 200 });
  });

  it('reports gateway 502/503/504 as unavailable and reads blobs within the byte limit', async () => {
    const onUnavailable = vi.fn();
    for (const status of [502, 503, 504]) {
      const http = new Http(async () => new Response('', { status }), {
        onUnavailable,
      });
      await expect(http.json('/api/v1/x', anything)).rejects.toMatchObject({
        code: 'unavailable',
      });
    }
    expect(onUnavailable).toHaveBeenCalledTimes(3);

    const chunks = [new TextEncoder().encode('hello '), new TextEncoder().encode('world')];
    const stream = () =>
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            for (const chunk of chunks) controller.enqueue(chunk);
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/plain' } },
      );
    const blob = await new Http(async () => stream()).blob('/api/v1/x', 11);
    expect(blob.type).toBe('text/plain');
    await expect(blob.text()).resolves.toBe('hello world');
    await expect(
      new Http(async () => stream()).blob('/api/v1/x', 10),
    ).rejects.toMatchObject({ code: 'capacity_exceeded', uncertain: false });
  });

  it('omits empty query values', () => {
    expect(
      queryString({ a: '1', b: '', c: undefined, d: null, e: 0, f: false }),
    ).toBe('?a=1&e=0&f=false');
    expect(queryString({})).toBe('');
    expect(queryString(new URLSearchParams({ assignee: '', suspicious: 'false' }))).toBe('?assignee=&suspicious=false');
  });

  it('suppresses onDenied and onUnavailable for aborted or scope-changed 401/403/503 responses', async () => {
    const onDenied = vi.fn();
    const onUnavailable = vi.fn();

    // 1. Caller aborts before 401 response resolves -> cancelled, denied === false, onDenied NOT called.
    const abortCtrl = new AbortController();
    let resolveAborted!: (res: Response) => void;
    const abortedHttp = new Http(
      () => new Promise<Response>((resolve) => { resolveAborted = resolve; }),
      { onDenied, onUnavailable },
    );
    const abortedReq = abortedHttp.json('/api/v1/x', anything, { signal: abortCtrl.signal });
    abortCtrl.abort();
    resolveAborted(new Response(JSON.stringify({ code: 'unauthenticated' }), { status: 401 }));
    await expect(abortedReq).rejects.toMatchObject({
      code: 'cancelled',
      denied: false,
      status: undefined,
    });
    expect(onDenied).not.toHaveBeenCalled();

    // 2. Scope (epoch / school) changes while 403 is in flight -> cancelled, denied === false, onDenied NOT called.
    let currentScope = '1:school-a';
    let resolveScoped!: (res: Response) => void;
    const scopedHttp = new Http(
      () => new Promise<Response>((resolve) => { resolveScoped = resolve; }),
      { getScopeKey: () => currentScope, onDenied, onUnavailable },
    );
    const staleReq = scopedHttp.json('/api/v1/x', anything);
    currentScope = '1:school-b';
    resolveScoped(new Response(JSON.stringify({ code: 'forbidden' }), { status: 403 }));
    await expect(staleReq).rejects.toMatchObject({
      code: 'cancelled',
      denied: false,
      status: undefined,
    });
    expect(onDenied).not.toHaveBeenCalled();
    expect(onUnavailable).not.toHaveBeenCalled();

    // 3. Stale-scope 503 on Http must NOT invoke onUnavailable.
    let resolve503!: (res: Response) => void;
    const stale503Http = new Http(
      () => new Promise<Response>((resolve) => { resolve503 = resolve; }),
      { getScopeKey: () => currentScope, onDenied, onUnavailable },
    );
    const stale503Req = stale503Http.json('/api/v1/x', anything);
    currentScope = '1:school-c';
    resolve503(new Response('', { status: 503 }));
    await expect(stale503Req).rejects.toMatchObject({
      code: 'cancelled',
      status: undefined,
    });
    expect(onUnavailable).not.toHaveBeenCalled();

    // 4. Aborted 401 with empty body on createScopedBrowserTransport / SDK must NOT invoke onDenied.
    const sdkAbort = new AbortController();
    let resolveSdk401!: (res: Response) => void;
    let sdkStartedResolve!: () => void;
    const sdkStarted = new Promise<void>((resolve) => { sdkStartedResolve = resolve; });
    const sdk = createAdminSdkClient(
      () =>
        new Promise<Response>((resolve) => {
          resolveSdk401 = resolve;
          sdkStartedResolve();
        }),
      { getScopeKey: () => currentScope, onDenied, onUnavailable },
    );
    const sdkReq = sdk.call(
      sdk.catalog.client.GET('/api/v1/catalog/objects/lookup', {
        params: { query: { ids: 'c1' } },
        signal: sdkAbort.signal,
      }),
    );
    await sdkStarted;
    sdkAbort.abort();
    resolveSdk401(new Response(null, { status: 401 }));
    await expect(sdkReq).rejects.toMatchObject({ code: 'cancelled' });
    expect(onDenied).not.toHaveBeenCalled();
    expect(onUnavailable).not.toHaveBeenCalled();
  });
});

it('shares SDK problem parsing for admin writes, preserving receipts and typed extensions', async () => {
  const operationId = 'a'.repeat(64);
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async () =>
    Response.json({
      type: 'https://example.test/problems/unavailable',
      title: 'Service unavailable',
      status: 503,
      code: 'dependency_unavailable',
      subcode: 'upstream_busy',
      request_id: 'trace-24',
      operation_id: operationId,
      retry_after_seconds: 12,
    }, {
      status: 503,
      headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '30', 'Cache-Control': 'no-store' },
    }),
  );
  const client = new Http(fetcher);
  const options = { method: 'POST', body: { count: 1 }, key: 'retry-key' };
  for (const call of [
    () => client.json('/api/v1/test', anything, options),
    () => client.send('/api/v1/test', options),
    () => client.blob('/api/v1/test', 1024, options),
  ]) {
    await expect(call()).rejects.toMatchObject({
      code: 'unavailable',
      status: 503,
      operationId,
      uncertain: false,
      subcode: 'upstream_busy',
      retryAfter: 12,
      requestId: 'trace-24',
      details: { code: 'dependency_unavailable', title: 'Service unavailable' },
    });
  }
  expect(fetcher).toHaveBeenCalledTimes(3);
  for (const [, init] of fetcher.mock.calls) {
    expect(new Headers(init?.headers).get('Idempotency-Key')).toBe('retry-key');
    expect(init?.body).toBe('{"count":1}');
  }
});

it('does not revoke an admin session for a structured guard challenge', async () => {
  const onDenied = vi.fn();
  const client = new Http(async () => Response.json({
    type: 'https://example.test/problems/forbidden',
    title: 'Challenge required',
    status: 403,
    code: 'forbidden',
    subcode: 'challenge_required',
    challenge: {
      nonce: 'fixture-nonce',
      level: 'L1',
      provider: 'tencent_captcha',
      captcha_app_id: 'example',
      category: 'review.read',
      expires_at: '2030-01-01T00:00:00Z',
    },
  }, { status: 403, headers: { 'Content-Type': 'application/problem+json' } }), { onDenied });
  await expect(client.json('/api/v1/test', anything)).rejects.toMatchObject({
    code: 'challenge_required', denied: false, isChallengeRequired: true,
  });
  expect(onDenied).not.toHaveBeenCalled();
});
