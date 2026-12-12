import { describe, expect, it, vi } from 'vitest'

import { Http } from '#/shared/api/http'

import sharedCases from '../../../tests/fixtures/verification-cases.json'
import { parseEntity, VerificationApi } from './api'

const application = { id: 'a1', school_id: 'synthetic', method: 'manual_material_review', stage: 'bachelor', kind: 'student', state: 'in_progress', revision: 1, created_at: '2026-10-28T00:00:00Z', updated_at: '2026-10-28T00:00:00Z', expires_at: '2026-10-28T00:30:00Z', credential_id: '', result_code: '' }
const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { 'Content-Type': 'application/json' } })
const client = (fetcher: typeof fetch) => new VerificationApi(new Http(fetcher))
const keyOf = (init?: RequestInit) => new Headers(init?.headers).get('Idempotency-Key') ?? ''

describe('verification contract boundary', () => {
  it('rejects malformed facts and unsupported method or state values', () => {
    expect(() => parseEntity('Summary', { campus_eligibility: true })).toThrow('incompatible')
    expect(() => parseEntity('Application', { ...application, state: 'unexpected' })).toThrow('incompatible')
    expect(() => parseEntity('Application', { ...application, revision: '1' })).toThrow('incompatible')
    expect(() => parseEntity('Application', { ...application, created_at: '2026-02-30T00:00:00Z' })).toThrow('incompatible')
    expect(parseEntity('Application', application).id).toBe('a1')
  })

  it('retains the idempotency key after a lost response and uses a new one for a new intent', async () => {
    const keys: string[] = []
    let fail = true
    const api = client(vi.fn(async (_url, init) => {
      keys.push(keyOf(init))
      if (fail) {
        fail = false
        throw new Error('network')
      }
      return json(application)
    }))
    await expect(api.write('Application', '/api/v1/verification/applications', { school_id: 'synthetic' })).rejects.toMatchObject({ code: 'network' })
    await api.write('Application', '/api/v1/verification/applications', { school_id: 'synthetic' })
    await api.write('Application', '/api/v1/verification/applications', { school_id: 'different' })
    expect(keys[0]).toBe(keys[1])
    expect(keys[2]).not.toBe(keys[0])
  })

  it('starts a fresh attempt only after a known durable failure', async () => {
    const keys: string[] = []
    const api = client(vi.fn(async (_url, init) => {
      keys.push(keyOf(init))
      return keys.length === 1 ? json({ code: 'dependency_unavailable', operation_id: 'a'.repeat(64) }, 503) : json(application)
    }))
    await expect(api.write('Application', '/api/v1/verification/applications', {})).rejects.toMatchObject({ code: 'unavailable', uncertain: false })
    await api.write('Application', '/api/v1/verification/applications', {})
    expect(keys[0]).not.toBe(keys[1])
  })

  it('keeps the same key when a gateway cannot confirm the outcome', async () => {
    const keys: string[] = []
    const api = client(vi.fn(async (_url, init) => {
      keys.push(keyOf(init))
      return keys.length === 1 ? json({ code: 'dependency_unavailable' }, 503) : json(application)
    }))
    await expect(api.write('Application', '/api/v1/verification/applications', {})).rejects.toMatchObject({ uncertain: true })
    await api.write('Application', '/api/v1/verification/applications', {})
    expect(keys[0]).toBe(keys[1])
  })

  it('follows a processing operation and resends the same request until it completes', async () => {
    const calls: string[] = []
    const api = client(vi.fn(async (url, init) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url)}`)
      if (String(url).includes('/operations/')) return json({ id: 'op', state: 'processing', code: '', expires_at: '2030-01-01T00:00:00Z' })
      return calls.length === 1 ? json({ operation_id: 'b'.repeat(64) }, 202) : json(application)
    }))
    await expect(api.write('Application', '/api/v1/verification/applications', {})).resolves.toMatchObject({ id: 'a1' })
    expect(calls).toEqual(['POST /api/v1/verification/applications', `GET /api/v1/verification/operations/${'b'.repeat(64)}`, 'POST /api/v1/verification/applications'])
  })

  it('keeps the original write key when the accepted operation cannot be read', async () => {
    const keys: string[] = []
    const api = client(vi.fn(async (url, init) => {
      if (String(url).includes('/operations/')) throw new Error('network')
      keys.push(keyOf(init))
      return keys.length === 1 ? json({ operation_id: 'b'.repeat(64) }, 202) : json(application)
    }))
    const path = '/api/v1/verification/applications'
    await expect(api.write('Application', path, {})).rejects.toMatchObject({ code: 'network', uncertain: true })
    await expect(api.write('Application', path, {})).resolves.toMatchObject({ id: 'a1' })
    expect(keys[0]).toBeTruthy()
    expect(keys).toEqual([keys[0], keys[0]])
  })

  it('times out a write when only part of its response body arrives', async () => {
    vi.useFakeTimers()
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined
    try {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          controller = stream
          stream.enqueue(new TextEncoder().encode('{"operation_id":'))
        },
      })
      const fetcher = vi.fn(async () => new Response(body, { status: 202 }))
      const outcome = client(fetcher).write('Application', '/api/v1/verification/applications', {})
        .catch((error: unknown) => error)
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
      await vi.advanceTimersByTimeAsync(25_000)
      const result = await Promise.race([outcome, Promise.resolve('pending')])
      expect(result).toMatchObject({ code: 'timeout', uncertain: true })
    } finally {
      try { controller?.close() } catch { /* the deadline already cancelled the stream */ }
      vi.useRealTimers()
    }
  })

  it('requires a positive console authorization and never trusts local role hints', async () => {
    await expect(client(async () => json({ allowed: false })).consoleAccess()).rejects.toMatchObject({ code: 'forbidden' })
    await expect(client(async () => json({ allowed: true })).consoleAccess()).resolves.toBe(true)
  })

  it('reads list pages with the last id as the next cursor', async () => {
    const api = client(async () => json(Array.from({ length: 25 }, (_, index) => ({ ...application, id: `a${index}` }))))
    await expect(api.list('Application', '/api/v1/verification/applications')).resolves.toMatchObject({ next: 'a24' })
  })

  it('keeps the selected school separate from pagination parameters in the jobs request', async () => {
    const fetcher = vi.fn(async () => json([]))
    const api = client(fetcher)
    await api.list('Job', '/api/v1/admin/verification/jobs?school_id=school-1', { limit: 25, after: 'previous' })
    expect(fetcher).toHaveBeenCalledWith(
      '/api/v1/admin/verification/jobs?school_id=school-1&limit=25&after=previous',
      expect.any(Object),
    )
  })
})

for (const sample of sharedCases.cases) {
  it(`shared contract: ${sample.name}`, () => {
    if (!['AdminOverview', 'Application', 'EmailChallenge', 'EmailInput', 'IdentityInput', 'IdentityMasked', 'Problem', 'RemovalRequest', 'School', 'Summary', 'VerifyInput'].includes(sample.kind)) throw new Error('unknown shared fixture schema')
    // The fixture schema name is checked against the supported contract cases above.
    const parse = () => parseEntity(sample.kind as 'AdminOverview' | 'Application' | 'EmailChallenge' | 'EmailInput' | 'IdentityInput' | 'IdentityMasked' | 'Problem' | 'RemovalRequest' | 'School' | 'Summary' | 'VerifyInput', sample.body)
    if (sample.accepted) expect(parse).not.toThrow()
    else expect(parse).toThrow('incompatible')
  })
}

describe('production verification contract', () => {
  it('accepts the documented minimal identity request and validates optional market consent', () => {
    const minimal = { name: '验收姓名', document_number: 'XYZ', consent: true };
    expect(parseEntity('IdentityInput', minimal)).toEqual(minimal);
    expect(() => parseEntity('IdentityInput',{...minimal, market_consent:{accepted:false}})).toThrow('incompatible');
    expect(() => parseEntity('IdentityInput',{...minimal, extra:true})).toThrow('incompatible');
  });
  it('validates the absolute retry time and the positive retry interval in a problem', () => {
    const problem = {
      type: 'about:blank', title: 'Too Many Requests', status: 429,
      request_id: 'fixture', code: 'rate_limited',
    };
    expect(() => parseEntity('Problem', { ...problem, retry_at: 'yesterday' })).toThrow('incompatible');
    expect(() => parseEntity('Problem', { ...problem, retry_after_seconds: 0 })).toThrow('incompatible');
  });
});
