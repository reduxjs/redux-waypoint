import { createElement } from 'react'
import { expect, test, vi } from 'vitest'

import { createContextKey, defineRoutes, index, layout, requestContext } from '../../src'
import { createRequestContext } from '../../src/request-context'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

type Viewer = { name: string }

const request = (path: string, init?: RequestInit) => new Request(new URL(path, 'https://example.com'), init)
const viewer = createContextKey<Viewer>('viewer')
const membership = createContextKey<{ role: string }>('membership')

test('requestContext recognizes only the read-only reader, even when another extra has the same get method', () => {
  const { middleware, loaders, seal } = createRequestContext()
  middleware.set(viewer, { name: 'Ada' })
  seal()

  const context = requestContext({ extra: loaders })
  expect(context).toBe(loaders)
  expect(context).not.toHaveProperty('set')
  expect(context?.get(viewer)).toEqual({ name: 'Ada' })
  expect(() => context?.get(membership)).toThrow('Request context "membership" has no value.')

  for (const extra of [undefined, null, false, 'custom', middleware, { ...loaders }, { context: loaders }]) {
    expect(requestContext({ extra })).toBeUndefined()
  }
})

test('loaders read the values that application and route middleware set', async () => {
  const handle = createDocumentHandler(
    defineRoutes([layout('team', [index('home')])]),
    {
      team: {
        middleware: [
          ({ context }) => {
            const role = context.get(viewer).name === 'Ada' ? 'owner' : 'member'
            context.set(membership, { role })
          },
        ],
        default: ({ children }) => children,
      },
      home: {
        loader: ({ context }) => ({ name: context.get(viewer).name, role: context.get(membership).role }),
        default: ({ data }) => createElement('p', null, `${data.name} is an ${data.role}`),
      },
    },
    createDefaultStore,
    [
      ({ request, context }) => {
        context.set(viewer, { name: request.headers.get('X-Viewer') ?? 'Guest' })
      },
    ],
  )

  const response = await handle(request('/', { headers: { 'X-Viewer': 'Ada' } }))

  expect(await response.text()).toContain('<p>Ada is an owner</p>')
})

test('reading a key that no middleware set fails the loader, and its ErrorBoundary shows a masked message', async () => {
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})

  try {
    const handle = createDocumentHandler(defineRoutes([index('home')]), {
      home: {
        loader: ({ context }) => ({ name: context.get(viewer).name }),
        ErrorBoundary: ({ error }) => createElement('p', null, error.message),
        default: ({ data }) => createElement('p', null, String(data.name)),
      },
    })

    const html = await (await handle(request('/'))).text()

    expect(html).toContain('<p>Unable to load this route.</p>')
    expect(html).not.toContain('viewer')
    expect(report).toHaveBeenCalledWith(
      'Module "home" failed.',
      new Error('Request context "viewer" has no value. Set it in middleware before loaders start.'),
    )
  } finally {
    report.mockRestore()
  }
})

test('loaders get a reader without set, and middleware cannot set values once loaders start', async () => {
  let loaderContext: object | undefined
  let setAfterLoadersStart: (() => void) | undefined

  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      middleware: [
        ({ context }) => {
          context.set(viewer, { name: 'Ada' })
          setAfterLoadersStart = () => context.set(viewer, { name: 'Grace' })
        },
      ],
      loader({ context }) {
        loaderContext = context
        return { name: context.get(viewer).name }
      },
      default: ({ data }) => createElement('p', null, String(data.name)),
    },
  })

  const response = await handle(request('/'))

  expect(await response.text()).toContain('<p>Ada</p>')
  expect(loaderContext).not.toHaveProperty('set')
  expect(setAfterLoadersStart).toThrow('Cannot set request context "viewer" after loaders start.')
})

test('concurrent requests read their own values, even when their middleware finishes in reverse order', async () => {
  const sessions = new Map([
    ['Ada', deferred<void>()],
    ['Grace', deferred<void>()],
  ])

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        loader: ({ context }) => ({ name: context.get(viewer).name }),
        default: ({ data }) => createElement('p', null, String(data.name)),
      },
    },
    createDefaultStore,
    [
      async ({ request, context }) => {
        const name = request.headers.get('X-Viewer')!
        await sessions.get(name)!.promise
        context.set(viewer, { name })
      },
    ],
  )

  const ada = handle(request('/', { headers: { 'X-Viewer': 'Ada' } }))
  const grace = handle(request('/', { headers: { 'X-Viewer': 'Grace' } }))

  sessions.get('Grace')!.resolve()
  expect(await (await grace).text()).toContain('<p>Grace</p>')

  sessions.get('Ada')!.resolve()
  expect(await (await ada).text()).toContain('<p>Ada</p>')
})

test('request context values stay out of the delivered document', async () => {
  const serviceToken = createContextKey<string>('service token')

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        loader: ({ context }) => ({ signedIn: context.get(serviceToken).length > 0 }),
        default: ({ data }) => createElement('p', null, data.signedIn ? 'Signed in' : 'Guest'),
      },
    },
    createDefaultStore,
    [
      ({ context }) => {
        context.set(serviceToken, 'context-sentinel-7f3a')
      },
    ],
  )

  const html = await (await handle(request('/'))).text()

  expect(html).toContain('<p>Signed in</p>')
  expect(html).not.toContain('context-sentinel')
})
