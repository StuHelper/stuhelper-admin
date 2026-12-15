import { reactive } from 'vue'

import { expect, it, vi } from 'vitest'

import { Http } from '../../shared/api/http'
import { Mutation } from '../../shared/api/mutation'
import { attributeText, type Category, type CategoryWrite, type Field, ResourcesApi } from './api'

const resource = { id: 'resource', revision: 1, state: 'draft', download_allowed: false, access_reason: 'not_published', owned: true }
const category: Category = {
  id: 'exam',
  names: { 'zh-CN': '试题' },
  enabled: true,
  fields: [],
  group_by: '',
  order: 1,
  revision: 1,
}
const draft: CategoryWrite = {
  names: { ...category.names },
  enabled: category.enabled,
  fields: category.fields,
  group_by: category.group_by,
  order: category.order,
  revision: category.revision,
}

it('retries unknown writes with the frozen nested payload and original key', async () => {
  const calls: RequestInit[] = []
  const api = new ResourcesApi(new Http(async (_url, init) => {
    calls.push(init ?? {})
    if (calls.length === 1) throw new TypeError('lost response')
    return Response.json(category)
  }))
  const mutation = new Mutation()
  const input = reactive(structuredClone(draft))
  await expect(mutation.run('create', input, (body, key) => api.putCategory('exam', body, key))).rejects.toMatchObject({ uncertain: true })
  input.names['zh-CN'] = '改名'
  await expect(mutation.run('other', input, (body, key) => api.putCategory('exam', body, key))).rejects.toMatchObject({ code: 'retry_required' })
  await mutation.run('create', input, (body, key) => api.putCategory('exam', body, key))
  expect(calls[0]?.body).toBe(calls[1]?.body)
  expect(calls[0]?.headers).toEqual(calls[1]?.headers)
  expect(mutation.uncertain).toBe(false)
})

it('releases a known rejected mutation and clears private state even for non-JSON denial', async () => {
  const clear = vi.fn()
  const api = new ResourcesApi(new Http(async () => new Response('login expired', { status: 401 }), { onDenied: clear }))
  const mutation = new Mutation()
  await expect(mutation.run('create', draft, (body, key) => api.putCategory('exam', body, key))).rejects.toMatchObject({ code: 'unauthenticated', uncertain: false })
  expect(clear).toHaveBeenCalledOnce()
  expect(mutation.uncertain).toBe(false)
})

it('rejects incompatible response shapes and retains unknown write outcomes', async () => {
  const fetcher = vi.fn(async () => Response.json({ ...category, revision: 'wrong' }))
  const api = new ResourcesApi(new Http(fetcher))
  const mutation = new Mutation()
  await expect(mutation.run('create', draft, (body, key) => api.putCategory('exam', body, key))).rejects.toMatchObject({ code: 'write_response_unrecognized', uncertain: true })
  expect(mutation.uncertain).toBe(true)
  await expect(mutation.retry()).rejects.toMatchObject({ code: 'write_response_unrecognized' })
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('passes current host credentials and cancellation on every request', async () => {
  let credential = 'first'
  const seen: string[] = []
  const signals: AbortSignal[] = []
  const api = new ResourcesApi(new Http(async (_input, init) => {
    seen.push(credential)
    if (init?.signal) signals.push(init.signal)
    return Response.json(resource)
  }))
  const controller = new AbortController()
  await api.item('resource', controller.signal)
  credential = 'second'
  await api.item('resource', controller.signal)
  expect(seen).toEqual(['first', 'second'])
  controller.abort()
  expect(signals.every((signal) => signal.aborted)).toBe(true)
})

it('uses configured fields without category-name branches and preserves missing values', () => {
  const field: Field = { key: 'edition', names: { 'zh-CN': '版次' }, kind: 'integer', required: false, filterable: true, groupable: true, min: 1900, max: 2100 }
  expect(attributeText(field, { number: 2025 }, 'en-US')).toBe('2025')
  expect(attributeText(field, undefined, 'en-US')).toBe('')
})

it('reads resource categories beyond ten cursor pages and rejects repeated cursors', async () => {
  let page = 0
  const api = new ResourcesApi(new Http(async () => {
    page++
    return Response.json({ items: [], next_cursor: page < 11 ? String(page) : '' })
  }))
  await expect(api.categories()).resolves.toEqual([])
  expect(page).toBe(11)
  const cycle = new ResourcesApi(new Http(async () => Response.json({ items: [], next_cursor: 'same' })))
  await expect(cycle.categories()).rejects.toMatchObject({ code: 'incompatible' })
})
