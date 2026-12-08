import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { LoaderArgs } from '../../src'
import type { DocumentStore } from '../../src/store'

import { expect, test, vi } from 'vitest'
import { z } from 'zod'

import { createContextKey, response } from '../../src'
import { parseComponentInputs, serializeComponentInputs } from '../../src/modules/component-inputs'
import { InvalidComponentProps } from '../../src/modules/component-protocol'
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
  const loader = ({ context }: LoaderArgs<unknown, DocumentStore>) => ({
    greeting: `Hello, ${context.get(viewer).name}`,
  })

  expect(start('Greeting', { loader }, serializeComponentInputs({})).current()).toMatchObject({
    status: 'ready',
    fields: { data: { greeting: 'Hello, Ada' } },
  })
})

/** Start component loaders for one response to the home page. */
function homeLoaders() {
  const { request, store, context } = documentArgs('https://example.com/', '/')
  return componentLoaders({ request, store, context }, { params: {}, search: {} }, request.signal)
}

/** A Standard Schema whose validation the test writes by hand. */
function standardSchema(validate: StandardSchemaV1['~standard']['validate']): StandardSchemaV1 {
  return { '~standard': { version: 1, vendor: 'test', validate } }
}

test('a props schema that accepts the caller props as they are starts the loader with them', () => {
  const start = homeLoaders()
  const loader = vi.fn(({ props }: { props: object }) => ({ props }))
  const props = z.strictObject({ projectId: z.string() })

  const selection = start('ProjectCard', { loader, props }, serializeComponentInputs({ projectId: '42' }))

  expect(loader).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ props: { projectId: '42' } }))
  // A synchronous schema keeps a synchronous loader ready during the same render.
  expect(selection.current()).toMatchObject({ status: 'ready', fields: { data: { props: { projectId: '42' } } } })
})

test.each<[string, StandardSchemaV1, Record<string, unknown>]>([
  ['a typed coercion', z.object({ limit: z.coerce.number<number>() }), { limit: '10' }],
  ['a trimming schema', z.object({ projectId: z.string().trim() }), { projectId: ' 42 ' }],
  ['a transform', z.object({ projectId: z.string().transform(Number) }), { projectId: '42' }],
  [
    'a default that adds a field',
    z.object({ projectId: z.string(), limit: z.number().default(10) }),
    { projectId: '42' },
  ],
  ['a schema that strips unknown props', z.object({ projectId: z.string() }), { projectId: '42', archived: true }],
  ['a schema whose output is not JSON', z.object({ since: z.coerce.date() }), { since: '2026-01-01' }],
  ['a schema whose output is not a record', standardSchema(() => ({ value: null })), { projectId: '42' }],
  [
    'an asynchronous schema that adds a field',
    standardSchema(async (value) => ({ value: { ...(value as object), limit: 10 } })),
    { projectId: '42' },
  ],
  [
    'an asynchronous transform',
    z.object({ projectId: z.string().transform(async (id) => Number(id)) }),
    { projectId: '42' },
  ],
])(
  'props that %s accepts only by changing them never start the loader and fail with no producer to retry',
  async (_, props, callerProps) => {
    const start = homeLoaders()
    const loader = vi.fn(() => ({}))

    const selection = start('ProjectCard', { loader, props }, serializeComponentInputs(callerProps))
    const pending = selection.current()
    if (pending.status !== 'pending') throw new Error('Expected a pending selection')

    const changed = 'The props schema of managed component "ProjectCard" changed the props it accepted.'
    await expect(pending.work).rejects.toStrictEqual(new InvalidComponentProps(changed))
    expect(loader).not.toHaveBeenCalled()
    expect(selection.current()).toMatchObject({
      status: 'failed',
      error: expect.any(InvalidComponentProps),
      producer: undefined,
    })
  },
)

test('a schema output that differs only in key order, undefined fields or -0 still admits the props', () => {
  const loader = vi.fn(() => ({}))
  const props = standardSchema(() => ({ value: { offset: -0, label: undefined, projectId: '42' } }))

  const caller = serializeComponentInputs({ projectId: '42', offset: 0 })
  const selection = homeLoaders()('Filters', { loader, props }, caller)

  expect(loader).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ props: { offset: 0, projectId: '42' } }))
  expect(selection.current()).toMatchObject({ status: 'ready' })
})

test('an asynchronous props schema starts the loader once it admits the props', async () => {
  const start = homeLoaders()
  const loader = vi.fn(() => ({ title: 'Launch' }))
  const props = z.object({ projectId: z.string() }).refine(async ({ projectId }) => projectId !== 'archived')

  const selection = start('ProjectCard', { loader, props }, serializeComponentInputs({ projectId: '42' }))
  const pending = selection.current()
  if (pending.status !== 'pending') throw new Error('Expected the schema to settle later')
  expect(loader).not.toHaveBeenCalled()

  await pending.work
  expect(loader).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ props: { projectId: '42' } }))
  expect(selection.current()).toMatchObject({ status: 'ready', fields: { data: { title: 'Launch' } } })
})

test('a response that stops selecting while an asynchronous props schema runs never starts the loader', async () => {
  const { request, store, context } = documentArgs('https://example.com/', '/')
  const selections = new AbortController()
  const start = componentLoaders({ request, store, context }, { params: {}, search: {} }, selections.signal)
  const validation = deferred<StandardSchemaV1.Result<unknown>>()
  const loader = vi.fn(() => ({}))
  const props = standardSchema(() => validation.promise)

  const selection = start('ProjectCard', { loader, props }, serializeComponentInputs({ projectId: '42' }))
  const pending = selection.current()
  if (pending.status !== 'pending') throw new Error('Expected the schema to settle later')

  const ended = new Error('The response ended')
  selections.abort(ended)
  await expect(pending.work).rejects.toBe(ended)

  validation.resolve({ value: { projectId: '42' } })
  // The check that admits the props was attached to this promise first, so it has run once this await resumes.
  await validation.promise

  expect(loader).not.toHaveBeenCalled()
  expect(selection.current()).toMatchObject({ status: 'failed', error: ended })
})

test.each([
  ['a synchronous', z.object({ projectId: z.string() })],
  ['an asynchronous', z.object({ projectId: z.string() }).refine(async () => true)],
])('props that %s schema rejects never start the loader and fail with no producer to retry', async (_, props) => {
  const start = homeLoaders()
  const loader = vi.fn(() => ({}))

  const selection = start('ProjectCard', { loader, props }, serializeComponentInputs({ projectId: 42 }))
  const pending = selection.current()
  if (pending.status !== 'pending') throw new Error('Expected a pending selection')

  await expect(pending.work).rejects.toBeInstanceOf(InvalidComponentProps)
  expect(loader).not.toHaveBeenCalled()
  expect(selection.current()).toMatchObject({
    status: 'failed',
    error: expect.any(InvalidComponentProps),
    producer: undefined,
  })
})

test('equivalent props are validated once per response, like the loader they admit', () => {
  const validate = vi.fn((value: unknown) => ({ value }))
  const loader = vi.fn(() => ({}))
  const module = { loader, props: standardSchema(validate) }

  const start = homeLoaders()
  start('Filters', module, serializeComponentInputs({ offset: 0, label: undefined }))
  start('Filters', module, serializeComponentInputs({ offset: -0 }))
  expect(validate).toHaveBeenCalledExactlyOnceWith({ offset: 0 })

  start('Filters', module, serializeComponentInputs({ offset: 10 }))
  homeLoaders()('Filters', module, serializeComponentInputs({ offset: 0 }))

  expect(validate).toHaveBeenCalledTimes(3)
  expect(loader).toHaveBeenCalledTimes(3)
})

test('a props schema that throws fails the component with its error, which a retry may load again', async () => {
  const error = new Error('The schema service is unavailable')
  const loader = vi.fn(() => ({}))
  const props = standardSchema(() => {
    throw error
  })
  const caller = serializeComponentInputs({ projectId: '42' })

  const selection = homeLoaders()('ProjectCard', { loader, props }, caller)
  const pending = selection.current()
  if (pending.status !== 'pending') throw new Error('Expected a pending selection')

  await expect(pending.work).rejects.toBe(error)
  expect(loader).not.toHaveBeenCalled()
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
