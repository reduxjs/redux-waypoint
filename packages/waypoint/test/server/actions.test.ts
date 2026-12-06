import type { RequestMiddleware } from '../../src'
import type { RouteNode } from '../../src/routing/route-tree'
import type { DocumentStore } from '../../src/server/module-binding'

import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { action, createContextKey, defineRoutes, index, layout, route } from '../../src'
import { releaseQueries } from '../../src/internal/query-cache'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

vi.mock('../../src/internal/query-cache', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/internal/query-cache')>()
  return { ...original, releaseQueries: vi.fn(original.releaseQueries) }
})

const viewer = createContextKey<string>('viewer')

/** Name the first node that uses `file`, as the browser does from the route it rendered. */
function nodeOf(routes: readonly RouteNode[], file: string) {
  return routes.find((node) => node.file === file)!.id
}

/** An empty header value leaves that header out. */
function post(path: string, identity: string | null, input?: unknown, headers: Record<string, string> = {}) {
  const request = new Request(new URL(path, 'https://example.com'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://example.com',
      'Sec-Fetch-Site': 'same-origin',
      ...(identity === null ? {} : { 'X-Waypoint-Action': identity }),
      ...headers,
    },
    body: input === undefined ? '' : JSON.stringify(input),
  })

  for (const [name, value] of Object.entries(headers)) {
    if (value === '') request.headers.delete(name)
  }

  return request
}

function captureErrorLog() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

/** A project store that persists between requests, like a database. */
function projectsApp(applicationMiddleware: RequestMiddleware[] = []) {
  const names = new Map([['alpha', 'Alpha']])
  const stores: DocumentStore[] = []
  const events: string[] = []

  const routes = defineRoutes([layout('shell', [route('projects/:id', 'project')])])

  const handle = createDocumentHandler(
    routes,
    {
      shell: {
        middleware: [
          async ({ request, context }, next) => {
            const name = request.headers.get('X-Viewer')
            if (!name) return Response.redirect(new URL('/sign-in', request.url), 303)

            events.push('shell before')
            context.set(viewer, name)
            await next()
            events.push('shell after')
          },
        ],
        default: ({ children }) => children,
      },
      project: {
        params: z.object({ id: z.string().regex(/^[a-z]+$/) }),
        actions: {
          rename: action({
            input: z.object({ name: z.string().trim().min(1) }),
            handler(input, { params, context, store, request }) {
              events.push('rename')
              stores.push(store as DocumentStore)

              const { id } = params as { id: string }
              if (context.get(viewer) !== 'Ada') throw new Response(null, { status: 403 })
              if (request.headers.get('X-Fail')) throw new Error('database password is hunter2')

              names.set(id, input.name)
              return { id, name: input.name }
            },
          }),
          leave: action({
            input: z.undefined(),
            handler() {
              throw new Response('Moved to the project list', {
                status: 303,
                headers: { Location: 'https://example.com/projects', 'Content-Type': 'text/plain' },
              })
            },
          }),
        },
        loader: ({ params }) => ({ name: names.get((params as { id: string }).id) }),
        default: ({ data }) => String(data.name),
      },
    },
    createDefaultStore,
    applicationMiddleware,
  )

  const rename = `${nodeOf(routes, 'project')}:rename`

  return { handle, names, stores, events, rename, routes }
}

describe('a declared action', () => {
  test('runs after middleware with validated input, parsed params, the request context and a new store', async () => {
    const app = projectsApp()

    const response = await app.handle(
      post('/projects/alpha', app.rename, { name: '  Renamed ' }, { 'X-Viewer': 'Ada' }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ data: { id: 'alpha', name: 'Renamed' } })
    expect(app.events).toEqual(['shell before', 'rename', 'shell after'])
    expect(app.names.get('alpha')).toBe('Renamed')
    expect(app.stores[0]!.getState().waypoint).toMatchObject({ pathname: '/projects/alpha', pattern: '/projects/:id' })

    // A later page request reads the change from the shared service.
    const page = await app.handle(new Request('https://example.com/projects/alpha', { headers: { 'X-Viewer': 'Ada' } }))
    expect(await page.text()).toContain('Renamed')
  })

  test('answers invalid input with the schema issues and doesn’t run the handler', async () => {
    const app = projectsApp()

    const response = await app.handle(post('/projects/alpha', app.rename, { name: '   ' }, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ issues: [{ message: expect.any(String), path: ['name'] }] })
    expect(app.events).toEqual(['shell before', 'shell after'])
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test('middleware can deny the action before it runs', async () => {
    const app = projectsApp()

    const response = await app.handle(post('/projects/alpha', app.rename, { name: 'Renamed' }))

    expect(response.status).toBe(204)
    expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/sign-in')
    expect(response.headers.has('Location')).toBe(false)
    expect(app.events).toEqual([])
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test('a Response the handler throws answers the action', async () => {
    const app = projectsApp()

    const response = await app.handle(post('/projects/alpha', app.rename, { name: 'Renamed' }, { 'X-Viewer': 'Grace' }))

    expect(response.status).toBe(403)
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test('a redirect keeps the headers middleware set and names its location in a header', async () => {
    const app = projectsApp([
      async (_args, next) => {
        const response = await next()
        response.headers.append('Set-Cookie', 'flash=left; Path=/')
        return response
      },
    ])

    const leave = `${nodeOf(app.routes, 'project')}:leave`
    const response = await app.handle(post('/projects/alpha', leave, undefined, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(204)
    expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/projects')
    expect(response.headers.get('Set-Cookie')).toBe('flash=left; Path=/')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.has('Content-Type')).toBe(false)
  })

  test('an unexpected error answers with a 500 page that doesn’t reveal it', async () => {
    const report = captureErrorLog()
    const app = projectsApp()

    try {
      const response = await app.handle(
        post('/projects/alpha', app.rename, { name: 'Renamed' }, { 'X-Viewer': 'Ada', 'X-Fail': '1' }),
      )

      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain('hunter2')
      expect(report).toHaveBeenCalledWith(expect.objectContaining({ message: 'database password is hunter2' }))
    } finally {
      report.mockRestore()
    }
  })

  test('each request gets its own context and store', async () => {
    const app = projectsApp()
    const first = post('/projects/alpha', app.rename, { name: 'First' }, { 'X-Viewer': 'Ada' })
    const second = post('/projects/alpha', app.rename, { name: 'Second' }, { 'X-Viewer': 'Grace' })

    const [allowed, denied] = await Promise.all([app.handle(first), app.handle(second)])

    expect(allowed.status).toBe(200)
    expect(denied.status).toBe(403)
    expect(app.stores).toHaveLength(2)
    expect(app.stores[0]).not.toBe(app.stores[1])
    expect(app.names.get('alpha')).toBe('First')
  })

  test('keeps running after the client disconnects, since aborting can’t undo a mutation', async () => {
    const started = deferred<void>()
    const saving = deferred<void>()
    const saved = vi.fn()
    const routes = defineRoutes([index('home')])
    const handle = createDocumentHandler(routes, {
      home: {
        actions: {
          save: action({
            input: z.undefined(),
            async handler(_input, { request }) {
              started.resolve()
              await saving.promise
              saved(request.signal.aborted)
            },
          }),
        },
        default: () => null,
      },
    })

    const disconnect = new AbortController()
    const base = post('/', `${nodeOf(routes, 'home')}:save`)
    vi.mocked(releaseQueries).mockClear()
    const pending = handle(new Request(base, { signal: disconnect.signal }))

    await started.promise
    disconnect.abort(new Error('Disconnected'))
    await expect(pending).rejects.toBe(disconnect.signal.reason)

    // The handler's store keeps its queries until the handler finishes.
    expect(releaseQueries).not.toHaveBeenCalled()

    saving.resolve()
    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith(true))
    await vi.waitFor(() => expect(releaseQueries).toHaveBeenCalledOnce())
  })
})

describe('action identity', () => {
  const routes = defineRoutes([layout('projects', [index('overview')])])
  const handle = createDocumentHandler(routes, {
    projects: {
      actions: { archive: action({ input: z.undefined(), handler: () => 'layout' }) },
      default: ({ children }) => children,
    },
    overview: {
      actions: { archive: action({ input: z.undefined(), handler: () => 'index' }) },
      default: () => null,
    },
  })

  test('a layout and an index that share a URL each run their own action', async () => {
    const layoutAction = await handle(post('/', `${nodeOf(routes, 'projects')}:archive`))
    const indexAction = await handle(post('/', `${nodeOf(routes, 'overview')}:archive`))

    expect(await layoutAction.json()).toEqual({ data: 'layout' })
    expect(await indexAction.json()).toEqual({ data: 'index' })
  })

  test.each([
    ['an undeclared name', `${nodeOf(routes, 'overview')}:missing`],
    ['an inherited property', `${nodeOf(routes, 'overview')}:toString`],
    ['a route outside the matched chain', '99:archive'],
  ])('rejects %s', async (_case, identity) => {
    const response = await handle(post('/', identity))

    expect(response.status).toBe(404)
  })

  test('the module must declare each action with action()', () => {
    const modules = (actions: unknown) => ({ home: { actions, default: () => null } })
    const home = defineRoutes([index('home')])

    expect(() => createDocumentHandler(home, modules({ save: { input: z.undefined(), handler() {} } }))).toThrow(
      'Route module "home" must declare action "save" with action().',
    )
    expect(() => createDocumentHandler(home, modules(new Map()))).toThrow(
      'Route module "home" must export actions as an object of action() declarations.',
    )
  })
})

describe('action requests', () => {
  const guard = vi.fn()
  const handler = vi.fn()
  const routes = defineRoutes([index('home')])
  const handle = createDocumentHandler(
    routes,
    { home: { actions: { save: action({ input: z.unknown(), handler }) }, default: () => 'Home' } },
    createDefaultStore,
    [guard],
  )
  const save = `${nodeOf(routes, 'home')}:save`

  test('trusts the browser’s same-origin check when a proxy rewrites the Host', async () => {
    handler.mockClear()
    const request = post('/', save, { saved: true }, { Origin: 'https://app.example' })

    expect((await handle(request)).status).toBe(200)
    expect(handler).toHaveBeenCalledOnce()
  })

  test('rejects a body larger than 1 MiB before middleware runs', async () => {
    guard.mockClear()

    const response = await handle(post('/', save, 'x'.repeat(1024 * 1024)))

    expect(response.status).toBe(413)
    expect(guard).not.toHaveBeenCalled()
  })

  test.each([
    ['from another site', 403, { 'Sec-Fetch-Site': 'cross-site' }],
    ['from another origin', 403, { Origin: 'https://attacker.example', 'Sec-Fetch-Site': '' }],
    ['from an opaque origin', 403, { Origin: 'null', 'Sec-Fetch-Site': '' }],
    ['with a form content type', 415, { 'Content-Type': 'application/x-www-form-urlencoded' }],
    ['with a malformed identity', 400, { 'X-Waypoint-Action': 'save' }],
  ])('rejects a request %s before middleware runs', async (_case, status, headers) => {
    guard.mockClear()
    const response = await handle(post('/', save, {}, headers))

    expect(response.status).toBe(status)
    expect(guard).not.toHaveBeenCalled()
    expect(handler).not.toHaveBeenCalled()
  })

  test('rejects a body that isn’t JSON', async () => {
    const request = new Request(post('/', save), { body: '{' })

    expect((await handle(request)).status).toBe(400)
    expect(handler).not.toHaveBeenCalled()
  })

  test('rejects a POST without an action identity', async () => {
    expect((await handle(post('/', null, {}))).status).toBe(400)
  })

  test('accepts a client that sends neither fetch metadata nor an origin', async () => {
    const request = post('/', save, { saved: true }, { Origin: '', 'Sec-Fetch-Site': '' })

    expect(await (await handle(request)).json()).toEqual({ data: undefined })
    expect(handler).toHaveBeenCalledWith({ saved: true }, expect.anything())
  })

  test('GET and HEAD render the page without running an action', async () => {
    handler.mockClear()
    const headers = { 'X-Waypoint-Action': save }

    const page = await handle(new Request('https://example.com/', { headers }))
    const head = await handle(new Request('https://example.com/', { method: 'HEAD', headers }))

    expect(await page.text()).toContain('Home')
    expect(head.status).toBe(200)
    expect(handler).not.toHaveBeenCalled()
  })

  test('other methods are not allowed', async () => {
    const response = await handle(new Request('https://example.com/', { method: 'PUT' }))

    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET, HEAD, POST')
  })

  test('an application without actions doesn’t accept POST', async () => {
    const pages = createDocumentHandler(defineRoutes([index('home')]), { home: { default: () => 'Home' } })

    const response = await pages(post('/', save, {}))

    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET, HEAD')
  })

  test('rejects an action whose route inputs fail validation', async () => {
    const app = projectsApp()

    const response = await app.handle(post('/projects/BAD', app.rename, { name: 'x' }, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(400)
    expect(app.events).toEqual([])
  })
})
