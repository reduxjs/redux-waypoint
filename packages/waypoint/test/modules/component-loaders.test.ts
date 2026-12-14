import type { ComponentLoaderArgs } from '../../src'
import type { DocumentStore } from '../../src/store'

import { expect, test, vi } from 'vitest'

import { createContextKey, response } from '../../src'
import { parseComponentInputs, serializeComponentInputs } from '../../src/modules/component-inputs'
import { createRequestContext } from '../../src/request-context'
import { componentLoaders } from '../../src/server/component-loaders'
import { createDefaultStore } from '../../src/store'
import { deferred } from '../helpers/async'

function documentArgs(url: string, pattern: string) {
  const request = new Request(url)
  const store = createDefaultStore({ pathname: new URL(url).pathname, pattern })
  const { loaders: context, seal } = createRequestContext()
  seal()

  return { request, store, context }
}

test('equivalent caller records share execution, while presentations and requests remain independent', async () => {
  const { request, store, context } = documentArgs('https://example.com/projects/42', '/projects/:id')
  const inputs = { params: { id: '42' }, search: { tab: 'activity' } }

  const gate = deferred<string>()
  const loader = vi.fn(() => ({ name: gate.promise }))
  const start = componentLoaders({ request, store, context }, inputs, request.signal)
  const props = { id: '42', filters: { a: 1, b: 2 } }

  const first = start('Activity', { loader }, serializeComponentInputs(props))
  const second = start('Activity', { loader }, serializeComponentInputs({ filters: { b: 2, a: 1 }, id: '42' }))

  expect(first).not.toBe(second)
  expect(loader).toHaveBeenCalledExactlyOnceWith({ request, store, context, ...inputs, props })

  const pending = first.current()
  expect(pending.status).toBe('pending')
  expect(second.current().status).toBe('pending')

  start('Activity', { loader }, serializeComponentInputs({ id: '7' }))
  const anotherResponse = componentLoaders({ request, store, context }, inputs, request.signal)
  anotherResponse('Activity', { loader }, serializeComponentInputs(props))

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
  const { request, store, context } = documentArgs('https://example.com/', '/')
  const start = componentLoaders({ request, store, context }, { params: {}, search: {} }, request.signal)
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
    context,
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
  const { request, store, context } = documentArgs('https://example.com/', '/')
  const start = componentLoaders({ request, store, context }, { params: {}, search: {} }, request.signal)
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

test('component loaders read the request context that middleware set for the document', () => {
  const viewer = createContextKey<{ name: string }>('viewer')
  const { middleware: middlewareContext, loaders: context, seal } = createRequestContext()
  middlewareContext.set(viewer, { name: 'Ada' })
  seal()

  const request = new Request('https://example.com/')
  const store = createDefaultStore({ pathname: '/', pattern: '/' })
  const start = componentLoaders({ request, store, context }, { params: {}, search: {} }, request.signal)
  const loader = ({ context }: ComponentLoaderArgs<{}, DocumentStore>) => ({
    greeting: `Hello, ${context.get(viewer).name}`,
  })

  expect(start('Greeting', { loader }, serializeComponentInputs({})).current()).toMatchObject({
    status: 'ready',
    fields: { data: { greeting: 'Hello, Ada' } },
  })
})

test('an abandoned selection cannot start a component loader', () => {
  const args = documentArgs('https://example.com/', '/')
  const selections = new AbortController()
  const start = componentLoaders(args, { params: {}, search: {} }, selections.signal)
  const loader = vi.fn(() => ({}))

  selections.abort()

  expect(() => start('ProjectCard', { loader }, '{}')).toThrow(selections.signal.reason)
  expect(loader).not.toHaveBeenCalled()
})

test('a loader can reject caller props before work starts and retain the component as the retry producer', async () => {
  const args = documentArgs('https://example.com/', '/')
  const start = componentLoaders(args, { params: {}, search: {} }, args.request.signal)
  const caller = serializeComponentInputs({ projectId: 42 })
  const error = new Error('Invalid project ID')

  const selection = start(
    'ProjectCard',
    {
      loader({ props }) {
        if (typeof props.projectId !== 'string') throw error

        return { projectId: props.projectId }
      },
    },
    caller,
  )
  const pending = selection.current()
  if (pending.status !== 'pending') throw new Error('Expected a pending selection')

  await expect(pending.work).rejects.toBe(error)
  expect(selection.current()).toMatchObject({
    status: 'failed',
    error,
    producer: JSON.stringify(['ProjectCard', caller]),
  })
})

test.each([
  ['response()', () => response({ name: 'Ada' }, { status: 404 })],
  ['a Response', () => new Response('Not found', { status: 404 })],
  [
    'a thrown Response',
    () => {
      throw new Response('Not found', { status: 404 })
    },
  ],
])('a component loader can’t answer with %s, so it can’t change the page’s response', async (_kind, loader) => {
  const { request, store, context } = documentArgs('https://example.com/', '/')
  const start = componentLoaders({ request, store, context }, { params: {}, search: {} }, request.signal)

  const selection = start('Profile', { loader }, serializeComponentInputs({}))
  const pending = selection.current()
  if (pending.status === 'pending') await pending.work.catch(() => {})

  expect(selection.current()).toMatchObject({
    status: 'failed',
    error: expect.objectContaining({ message: expect.stringContaining('Only a route loader can choose the response') }),
  })
})
