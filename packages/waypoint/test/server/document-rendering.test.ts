import type { LoaderArgs, RequestMiddleware } from '../../src'
import type { ModuleTable } from '../../src/server/module-binding'
import type { RenderDocument } from '../../src/server/request'

import { expect, test } from 'vitest'

import { action, defineRoutes, documentRendering, response, route } from '../../src'
import { actionFieldName } from '../../src/actions/form-fields'
import { actionIdentity } from '../../src/actions/protocol'
import { actionOwnerId } from '../../src/server/actions'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'

const routes = defineRoutes([route('notes', 'notes'), route('settings', 'settings')])

/**
 * A notes page with an action and a settings page with its own middleware. The renderer answers with the rendering it
 * received, and `reads` records what each loader read from the request context.
 */
function createApp(middleware: RequestMiddleware[] = [], settingsMiddleware: RequestMiddleware[] = []) {
  const reads: string[] = []

  function loader({ context }: LoaderArgs<unknown>) {
    reads.push(context.get(documentRendering))
    return {}
  }

  const modules = {
    notes: {
      loader,
      actions: {
        save: action({
          handler(input: { note: string }) {
            if (!input?.note) return response({ issues: [{ message: 'Write a note.' }] }, { status: 422 })
          },
        }),
      },
      default: () => null,
    },
    settings: { middleware: settingsMiddleware, loader, default: () => null },
  }

  const render: RenderDocument = async (document, lifetime) => {
    lifetime.finishSelections()
    return new Response(document.rendering)
  }

  const handle = createRequestHandler({
    routes,
    modules: modules as ModuleTable,
    createStore: createDefaultStore,
    render,
    middleware,
  })

  return { handle, reads }
}

const request = (path: string) => new Request(new URL(path, 'https://example.com'))

const completeDocument: RequestMiddleware = ({ context }) => {
  context.set(documentRendering, 'complete')
}

test('a document streams unless middleware asks for it complete', async () => {
  const app = createApp()

  expect(await (await app.handle(request('/notes'))).text()).toBe('streaming')
  expect(app.reads).toEqual(['streaming'])
})

test('application middleware can ask for every document complete', async () => {
  const app = createApp([completeDocument])

  expect(await (await app.handle(request('/notes'))).text()).toBe('complete')
  expect(await (await app.handle(request('/settings'))).text()).toBe('complete')
  expect(app.reads).toEqual(['complete', 'complete'])
})

test('route middleware asks only for its own pages complete', async () => {
  const app = createApp([], [completeDocument])

  expect(await (await app.handle(request('/settings'))).text()).toBe('complete')
  expect(await (await app.handle(request('/notes'))).text()).toBe('streaming')
})

test('later middleware can ask for a streamed document again', async () => {
  const app = createApp([completeDocument], [({ context }) => context.set(documentRendering, 'streaming')])

  expect(await (await app.handle(request('/settings'))).text()).toBe('streaming')
})

test('middleware can’t change the rendering once the loaders start', async () => {
  const errors: unknown[] = []
  const app = createApp([
    async ({ context }, next) => {
      await next()
      try {
        context.set(documentRendering, 'complete')
      } catch (error) {
        errors.push(error)
      }
    },
  ])

  expect(await (await app.handle(request('/notes'))).text()).toBe('streaming')
  expect(errors).toEqual([new Error('Cannot set request context "document rendering" after loaders start.')])
})

test('the page for an invalid native submission starts complete, and its middleware sees that', async () => {
  const seen: string[] = []
  const app = createApp([
    ({ request, context }) => {
      seen.push(`${request.method} ${context.get(documentRendering)}`)
    },
  ])

  const ownerId = await actionOwnerId(routes, routes[0]!)
  const response = await app.handle(
    new Request('https://example.com/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin' },
      body: new URLSearchParams([
        [actionFieldName(actionIdentity(ownerId, 'save')), ''],
        ['note', ''],
      ]),
    }),
  )

  expect(response.status).toBe(422)
  expect(await response.text()).toBe('complete')
  expect(seen).toEqual(['POST streaming', 'GET complete'])
  expect(app.reads).toEqual(['complete'])
})
