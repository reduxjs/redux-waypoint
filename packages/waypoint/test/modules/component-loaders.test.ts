import { expect, test, vi } from 'vitest'

import { serializeComponentInputs } from '../../src/modules/component-inputs'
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

test('component keys preserve JSON value distinctions and reject ambiguous inputs', () => {
  const cycle: Record<string, unknown> = {}
  cycle.self = cycle
  for (const props of [cycle, { x: undefined }, { x: NaN }, { x: new Date() }, { x: () => {} }, { data: {} }]) {
    expect(() => serializeComponentInputs(props)).toThrow()
  }
  expect(serializeComponentInputs({ ids: [1, 2] })).not.toBe(serializeComponentInputs({ ids: [2, 1] }))
})
