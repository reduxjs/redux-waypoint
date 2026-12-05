import { expect, test, vi } from 'vitest'

import { parseComponentInputs, serializeComponentInputs } from '../../src/modules/component-inputs'
import { componentLoaders } from '../../src/server/component-loaders'
import { createDefaultStore } from '../../src/store'
import { deferred } from '../helpers/async'

test('equivalent caller records share execution, while presentations and requests remain independent', async () => {
  const request = new Request('https://example.com/projects/42')
  const store = createDefaultStore({ pathname: '/projects/42', pattern: '/projects/:id' })
  const inputs = { params: { id: '42' }, search: { tab: 'activity' } }

  const gate = deferred<string>()
  const loader = vi.fn(() => ({ name: gate.promise }))
  const start = componentLoaders(request, store, inputs, request.signal)
  const props = { id: '42', filters: { a: 1, b: 2 } }

  const first = start('Activity', { loader }, serializeComponentInputs(props))
  const second = start('Activity', { loader }, serializeComponentInputs({ filters: { b: 2, a: 1 }, id: '42' }))

  expect(first).not.toBe(second)
  expect(loader).toHaveBeenCalledExactlyOnceWith({ request, store, ...inputs, props })

  const pending = first.current()
  expect(pending.status).toBe('pending')
  expect(second.current().status).toBe('pending')

  start('Activity', { loader }, serializeComponentInputs({ id: '7' }))
  componentLoaders(request, store, inputs, request.signal)('Activity', { loader }, serializeComponentInputs(props))

  expect(loader).toHaveBeenCalledTimes(3)

  gate.resolve('ready')
  if (pending.status !== 'pending') throw new Error('Expected pending data')
  await pending.work

  expect(first.current()).toMatchObject({
    status: 'ready',
    fields: { data: { name: 'ready' }, loaderData: { name: gate.promise } },
  })
})

test('omitted fields and signed zeros share a loader and supply the same canonical props', () => {
  const request = new Request('https://example.com/')
  const store = createDefaultStore({ pathname: '/', pattern: '/' })
  const start = componentLoaders(request, store, { params: {}, search: {} }, request.signal)
  const loader = vi.fn(() => ({}))

  const omitted = serializeComponentInputs({ offset: 0, filters: [{}] })
  const explicit = serializeComponentInputs({ label: undefined, offset: -0, filters: [{ tag: undefined }] })

  expect(explicit).toBe(omitted)
  expect(parseComponentInputs(explicit)).toStrictEqual({ offset: 0, filters: [{}] })

  start('List', { loader }, explicit)
  start('List', { loader }, omitted)

  expect(loader).toHaveBeenCalledExactlyOnceWith({
    request,
    store,
    params: {},
    search: {},
    props: { offset: 0, filters: [{}] },
  })
})

test('component keys preserve JSON value distinctions and reject unsupported inputs', () => {
  const cycle: Record<string, unknown> = {}
  cycle.self = cycle

  for (const props of [
    cycle,
    { x: [undefined] },
    { x: Array(1) },
    { x: NaN },
    { x: new Date() },
    { x: () => {} },
    { data: {} },
    { retry: true },
  ]) {
    expect(() => serializeComponentInputs(props)).toThrow()
  }

  expect(serializeComponentInputs({ ids: [1, 2] })).not.toBe(serializeComponentInputs({ ids: [2, 1] }))
})

test('a component selecting an inherited promise reports its original loader as producer', async () => {
  const request = new Request('https://example.com/')
  const store = createDefaultStore({ pathname: '/', pattern: '/' })
  const start = componentLoaders(request, store, { params: {}, search: {} }, request.signal)
  const gate = deferred<string>()
  const caller = serializeComponentInputs({ id: 1 })
  const upstream = { loader: () => ({ value: gate.promise }), select: () => ({}) }
  start('Upstream', upstream, caller).current()

  const inherited = start('Consumer', { select: (_, { read }) => ({ value: read(gate.promise) }) }, caller)
  const pending = inherited.current()
  if (pending.status !== 'pending') throw new Error('Expected a pending selection')

  const error = new Error('Upstream failed')
  gate.reject(error)
  await expect(pending.work).rejects.toBe(error)
  expect(inherited.current()).toMatchObject({ status: 'failed', error, producer: JSON.stringify(['Upstream', caller]) })

  const arbitrary = Promise.reject(error)
  const unrelated = start('Consumer', { select: () => ({ value: arbitrary }) }, caller)
  const other = unrelated.current()
  if (other.status !== 'pending') throw new Error('Expected a pending selection')
  await expect(other.work).rejects.toBe(error)
  expect(unrelated.current()).toMatchObject({ status: 'failed', error, producer: undefined })
})
