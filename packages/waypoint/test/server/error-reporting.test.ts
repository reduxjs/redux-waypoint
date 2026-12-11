import type { RequestErrorReporter } from '../../src'

import { expect, test, vi } from 'vitest'
import { z } from 'zod'

import { action, defineRoutes, index } from '../../src'
import { actionIdentity } from '../../src/actions/protocol'
import { actionOwnerId } from '../../src/server/actions'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

const routes = defineRoutes([index('home')])
const request = () => new Request('https://example.test/')

test.each(['middleware', 'inputs', 'loader', 'selection'] as const)(
  'reports the original %s failure with its request and route module',
  async (phase) => {
    const error = new Error('private details')
    const fail = () => {
      throw error
    }
    const report = vi.fn<RequestErrorReporter>()
    const modules = {
      home: {
        middleware: phase === 'middleware' ? [fail] : [],
        search: z.object({}).transform(() => (phase === 'inputs' ? fail() : {})),
        loader: () => ({ title: phase === 'loader' ? fail() : 'Home' }),
        select: () => ({ title: phase === 'selection' ? fail() : 'Home' }),
        ErrorBoundary: () => 'Unavailable',
        default: () => 'Home',
      },
    }
    const handle = createDocumentHandler(routes, modules, createDefaultStore, [], undefined, report)
    const incoming = request()
    const response = await handle(incoming)
    expect(await response.text()).not.toContain(error.message)
    expect(response.status).toBe(phase === 'middleware' || phase === 'inputs' ? 500 : 200)
    expect(report).toHaveBeenCalledExactlyOnceWith(error, { phase, file: 'home', request: incoming })
  },
)

test('action errors carry the action name, while a thrown redirect follows the action protocol', async () => {
  const error = new Error('private action failure')
  const report = vi.fn<RequestErrorReporter>()
  const actions = {
    fail: action({
      handler() {
        throw error
      },
    }),
    leave: action({
      handler() {
        throw Response.redirect('https://example.test/next', 303)
      },
    }),
  }
  const handle = createDocumentHandler(
    routes,
    { home: { actions, default: () => null } },
    createDefaultStore,
    [],
    undefined,
    report,
  )
  const ownerId = await actionOwnerId(routes, routes[0]!)
  const post = (name: string) =>
    new Request(request(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Waypoint-Action': actionIdentity(ownerId, name) },
    })
  const incoming = post('fail')
  const response = await handle(incoming)
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain(error.message)
  expect(report).toHaveBeenCalledExactlyOnceWith(error, {
    phase: 'action',
    file: 'home',
    action: 'fail',
    request: incoming,
  })
  expect((await handle(post('leave'))).status).toBe(204)
  expect(report).toHaveBeenCalledTimes(1)
})

test.each(['throws', 'rejects'] as const)(
  'a reporter that %s leaves the sanitized response and logs the original error',
  async (mode) => {
    const original = new Error('original failure')
    const broken = new Error('reporter failed')
    const reporter: RequestErrorReporter = () => {
      if (mode === 'throws') throw broken
      return Promise.reject(broken)
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const handle = createDocumentHandler(
        routes,
        { home: { default: () => null } },
        createDefaultStore,
        [
          () => {
            throw original
          },
        ],
        undefined,
        reporter,
      )
      const response = await handle(request())
      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain(original.message)
      expect(log).toHaveBeenCalledWith(original)
      expect(log).toHaveBeenCalledWith('Application reportError failed.', broken)
    } finally {
      log.mockRestore()
    }
  },
)

test('ending an application response cancels an unfinished downstream action read without reporting a failure', async () => {
  const pulling = deferred<void>()
  const cancel = vi.fn()
  const report = vi.fn<RequestErrorReporter>()
  const handler = vi.fn()
  let downstream: Promise<Response> | undefined
  const handle = createDocumentHandler(
    routes,
    {
      home: { actions: { save: action({ handler }) }, default: () => null },
    },
    createDefaultStore,
    [
      async (_args, next) => {
        downstream = next()
        await pulling.promise
        return new Response(null, { status: 202 })
      },
    ],
    undefined,
    report,
  )

  const ownerId = await actionOwnerId(routes, routes[0]!)
  const incoming = new Request(request(), {
    method: 'POST',
    duplex: 'half',
    headers: { 'Content-Type': 'application/json', 'X-Waypoint-Action': actionIdentity(ownerId, 'save') },
    body: new ReadableStream({ pull: () => pulling.resolve(), cancel }, { highWaterMark: 0 }),
  })
  expect((await handle(incoming)).status).toBe(202)
  await downstream
  expect(cancel).toHaveBeenCalledOnce()
  expect(handler).not.toHaveBeenCalled()
  expect(report).not.toHaveBeenCalled()
})
