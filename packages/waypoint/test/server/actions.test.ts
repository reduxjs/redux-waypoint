import type { ReactNode } from 'react'

import type { ActionArgs, RequestMiddleware } from '../../src'
import type { RouteNode } from '../../src/routing/route-tree'
import type { DocumentStore } from '../../src/server/module-binding'

import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { action, createContextKey, defineRoutes, index, layout, route } from '../../src'
import { actionIdentity } from '../../src/actions/protocol'
import { releaseQueries } from '../../src/internal/query-cache'
import { actionOwnerId } from '../../src/server/actions'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

vi.mock('../../src/internal/query-cache', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/internal/query-cache')>()
  return { ...original, releaseQueries: vi.fn(original.releaseQueries) }
})

const viewer = createContextKey<string>('viewer')

/** Name an action of the first node that uses `file`, as the page that renders the node names it for the browser. */
async function actionOf(routes: readonly RouteNode[], file: string, name: string) {
  return actionIdentity(
    await actionOwnerId(
      routes,
      routes.find((node) => node.file === file)!,
    ),
    name,
  )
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
async function projectsApp(applicationMiddleware: RequestMiddleware[] = []) {
  const names = new Map([['alpha', 'Alpha']])
  const stores: DocumentStore[] = []
  const events: string[] = []

  const projectParams = z.object({ id: z.string().regex(/^[a-z]+$/) })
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
        params: projectParams,
        actions: {
          rename: action({
            input: z.object({ name: z.string().trim().min(1) }),
            handler(input, { params, context, store, request }: ActionArgs<{ params: typeof projectParams }>) {
              events.push('rename')
              stores.push(store as DocumentStore)

              const { id } = params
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
          // The browser shows the saved note from the answer, so the page doesn't refresh.
          note: action({
            input: z.object({ text: z.string().trim().min(1) }),
            revalidate: false,
            handler({ text }, { context }) {
              if (context.get(viewer) !== 'Ada') throw new Response(null, { status: 403 })
              if (text === 'sign out') throw Response.redirect('https://example.com/sign-in', 303)

              return { text }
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

  const rename = await actionOf(routes, 'project', 'rename')
  const note = await actionOf(routes, 'project', 'note')

  return { handle, names, stores, events, rename, note, routes }
}

describe('a declared action', () => {
  test('runs after middleware with validated input, parsed params, the request context and a new store', async () => {
    const app = await projectsApp()

    const response = await app.handle(
      post('/projects/alpha', app.rename, { name: '  Renamed ' }, { 'X-Viewer': 'Ada' }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    // The browser refreshes the page after it, since the action keeps the default.
    expect(response.headers.has('X-Waypoint-Action-Revalidate')).toBe(false)
    expect(response.headers.get('X-Waypoint-Action-Result')).toBe('success')
    expect(await response.json()).toEqual({ data: { id: 'alpha', name: 'Renamed' } })
    expect(app.events).toEqual(['shell before', 'rename', 'shell after'])
    expect(app.names.get('alpha')).toBe('Renamed')
    expect(app.stores[0]!.getState().waypoint).toMatchObject({ pathname: '/projects/alpha', pattern: '/projects/:id' })

    // A later page request reads the change from the shared service.
    const page = await app.handle(new Request('https://example.com/projects/alpha', { headers: { 'X-Viewer': 'Ada' } }))
    expect(await page.text()).toContain('Renamed')
  })

  test.each([
    ['Ada', 'Saved', 200, 'no-store'],
    ['Ada', '', 422, 'no-store'],
    ['Grace', 'Saved', 403, 'public'],
  ] as const)(
    'protects framework action results and leaves native answers to the application (%s, "%s", %i)',
    async (user, name, status, cache) => {
      const app = await projectsApp([
        async (_args, next) => {
          const response = await next()
          response.headers.set('Cache-Control', 'public')
          response.headers.set('CDN-Cache-Control', 'max-age=3600')
          response.headers.delete('X-Waypoint-Action-Result')
        },
      ])

      const answer = await app.handle(post('/projects/alpha', app.rename, { name }, { 'X-Viewer': user }))
      expect(answer.status).toBe(status)
      expect(answer.headers.get('Cache-Control')).toBe(cache)
      expect(answer.headers.get('CDN-Cache-Control')).toBe(cache === 'public' ? 'max-age=3600' : null)
    },
  )

  test('passes the owning route’s transformed params and search to its handler', async () => {
    const routes = defineRoutes([route('projects/:id', 'project')])
    const params = z.object({ id: z.coerce.number() })
    const search = z.object({ tags: z.string().transform((value) => value.split(',')) })
    type Module = { params: typeof params; search: typeof search }

    const handle = createDocumentHandler(routes, {
      project: {
        params,
        search,
        actions: {
          inspect: action({
            input: z.string(),
            handler(label, { params, search }: ActionArgs<Module>) {
              return { label, id: params.id, tags: search.tags }
            },
          }),
        },
        default: () => null,
      },
    })
    const result = await handle(post('/projects/42?tags=a,b', await actionOf(routes, 'project', 'inspect'), 'parsed'))
    expect(await result.json()).toEqual({ data: { label: 'parsed', id: 42, tags: ['a', 'b'] } })
  })

  test('an argumentless handler receives undefined for a direct call or an empty form object', async () => {
    const save = vi.fn((_input: undefined) => 'saved')
    const routes = defineRoutes([index('home')])
    const handle = createDocumentHandler(routes, {
      home: { actions: { save: action({ handler: save }) }, default: () => null },
    })
    const identity = await actionOf(routes, 'home', 'save')

    for (const input of [undefined, {}]) {
      const result = await handle(post('/', identity, input))
      expect(result.status).toBe(200)
      expect(await result.json()).toEqual({ data: 'saved' })
    }
    expect(save.mock.calls.map(([input]) => input)).toEqual([undefined, undefined])

    for (const input of [null, '', 0, false, [], ['field'], { name: '' }, { ['__proto__']: 'field' }]) {
      const result = await handle(post('/', identity, input))
      expect(result.status).toBe(422)
      expect(result.headers.get('X-Waypoint-Action-Result')).toBe('invalid')
      expect(await result.json()).toEqual({ issues: [{ message: 'This action does not accept input.' }] })
    }
    expect(save).toHaveBeenCalledTimes(2)
  })

  test('explicit schemas still distinguish an empty object from an omitted argument', async () => {
    const routes = defineRoutes([index('home')])
    const handle = createDocumentHandler(routes, {
      home: {
        actions: {
          fields: action({ input: z.strictObject({}), handler: (fields) => fields }),
          nothing: action({ input: z.undefined(), handler() {} }),
        },
        default: () => null,
      },
    })
    const fields = await actionOf(routes, 'home', 'fields')
    const nothing = await actionOf(routes, 'home', 'nothing')

    expect(await (await handle(post('/', fields, {}))).json()).toEqual({ data: {} })
    expect((await handle(post('/', fields))).status).toBe(422)
    expect((await handle(post('/', nothing, {}))).status).toBe(422)
    expect((await handle(post('/', nothing))).status).toBe(200)
  })

  test('answers invalid input with the schema issues and doesn’t run the handler', async () => {
    const app = await projectsApp()

    const response = await app.handle(post('/projects/alpha', app.rename, { name: '   ' }, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(422)
    expect(response.headers.get('X-Waypoint-Action-Result')).toBe('invalid')
    expect(await response.json()).toEqual({ issues: [{ message: expect.any(String), path: ['name'] }] })
    expect(app.events).toEqual(['shell before', 'shell after'])
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test('middleware can deny the action before it runs', async () => {
    const app = await projectsApp()

    const response = await app.handle(post('/projects/alpha', app.rename, { name: 'Renamed' }))

    expect(response.status).toBe(204)
    expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/sign-in')
    expect(response.headers.has('Location')).toBe(false)
    expect(app.events).toEqual([])
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test.each(['returns', 'throws'])(
    'application middleware %s a redirect before the action body is read',
    async (mode) => {
      const cancel = vi.fn()
      const app = await projectsApp([
        () => {
          const redirect = new Response(new ReadableStream({ cancel }), {
            status: 307,
            headers: { Location: '/sign-in', 'Set-Cookie': 'session=expired' },
          })
          if (mode === 'throws') throw redirect
          return redirect
        },
      ])
      const request = post('/projects/alpha', app.rename, { name: 'Denied' })
      const response = await app.handle(request)

      expect(response.status).toBe(204)
      expect(response.headers.get('X-Waypoint-Redirect')).toBe('/sign-in')
      expect(response.headers.has('Location')).toBe(false)
      expect(response.headers.get('Set-Cookie')).toBe('session=expired')
      expect(response.body).toBeNull()
      expect(cancel).toHaveBeenCalledOnce()
      expect(request.bodyUsed).toBe(false)
      expect(app.events).toEqual([])
      expect(app.names.get('alpha')).toBe('Alpha')
    },
  )

  test('a Response the handler throws answers the action', async () => {
    const app = await projectsApp()

    const response = await app.handle(post('/projects/alpha', app.rename, { name: 'Renamed' }, { 'X-Viewer': 'Grace' }))

    expect(response.status).toBe(403)
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test('a redirect keeps the headers middleware set and names its location in a header', async () => {
    const app = await projectsApp([
      async (_args, next) => {
        const response = await next()
        response.headers.append('Set-Cookie', 'flash=left; Path=/')
        response.headers.set('CDN-Cache-Control', 'public, max-age=600')
        return response
      },
    ])

    const leave = await actionOf(app.routes, 'project', 'leave')
    const response = await app.handle(post('/projects/alpha', leave, undefined, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(204)
    expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/projects')
    expect(response.headers.get('Set-Cookie')).toBe('flash=left; Path=/')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.has('Content-Type')).toBe(false)
    expect(response.headers.has('CDN-Cache-Control')).toBe(false)
  })

  test.each([
    ['returned 200', () => Response.json({ data: 'Saved' }), 200],
    ['returned 204', () => new Response(null, { status: 204 }), 204],
    [
      'thrown 204',
      () => {
        throw new Response(null, { status: 204 })
      },
      204,
    ],
  ] as const)(
    'marks a %s from a hydrated action even when JSON results would decline a refresh',
    async (_case, handler, status) => {
      const routes = defineRoutes([index('home')])
      const handle = createDocumentHandler(routes, {
        home: { actions: { save: action({ input: z.undefined(), revalidate: false, handler }) }, default: () => null },
      })

      const response = await handle(post('/', await actionOf(routes, 'home', 'save')))
      expect(response.status).toBe(status)
      expect(response.headers.get('X-Waypoint-Action-Result')).toBe('native')
      expect(response.headers.has('X-Waypoint-Action-Revalidate')).toBe(false)
    },
  )

  test('an unexpected error answers with a 500 page that doesn’t reveal it', async () => {
    const report = captureErrorLog()
    const app = await projectsApp()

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
    const app = await projectsApp()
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
    const cancel = vi.fn()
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
              return new Response(new ReadableStream({ cancel }))
            },
          }),
        },
        default: () => null,
      },
    })

    const disconnect = new AbortController()
    const base = post('/', await actionOf(routes, 'home', 'save'))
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
    expect(cancel).toHaveBeenCalledOnce()
  })
})

describe('an action that doesn’t revalidate', () => {
  const revalidateHeader = 'X-Waypoint-Action-Revalidate'

  test('marks its success, so the browser doesn’t refresh the page', async () => {
    const app = await projectsApp()

    const response = await app.handle(post('/projects/alpha', app.note, { text: ' Saved ' }, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(200)
    expect(response.headers.get(revalidateHeader)).toBe('none')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.json()).toEqual({ data: { text: 'Saved' } })
  })

  test.each([
    ['invalid input', { text: ' ' }, { 'X-Viewer': 'Ada' }, 422],
    ['a denial from its handler', { text: 'Saved' }, { 'X-Viewer': 'Grace' }, 403],
    ['a denial from middleware', { text: 'Saved' }, {}, 204],
    ['a redirect from its handler', { text: 'sign out' }, { 'X-Viewer': 'Ada' }, 204],
  ])('answers %s without the mark', async (_case, input, headers, status) => {
    const app = await projectsApp()

    const response = await app.handle(post('/projects/alpha', app.note, input, headers))

    expect(response.status).toBe(status)
    expect(response.headers.has(revalidateHeader)).toBe(false)
  })

  test('a redirect that middleware makes from its success still refreshes the page', async () => {
    const app = await projectsApp([
      async ({ request }, next) => {
        const response = await next()
        if (request.method !== 'POST') return response

        // The middleware keeps the action's headers, including its mark.
        const headers = new Headers(response.headers)
        headers.set('Location', 'https://example.com/projects')
        return new Response(null, { status: 303, headers })
      },
    ])

    const response = await app.handle(post('/projects/alpha', app.note, { text: 'Saved' }, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(204)
    expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/projects')
    expect(response.headers.has('X-Waypoint-Action-Result')).toBe(false)
    expect(response.headers.has(revalidateHeader)).toBe(false)
  })
})

describe('an action request that ends before its handler starts', () => {
  /** Hold the schema check until the test releases it. */
  function heldValidation() {
    const checking = deferred<void>()
    const release = deferred<void>()
    const input = z.unknown().refine(async () => {
      checking.resolve()
      await release.promise
      return true
    })

    return { input, checking: checking.promise, release: () => release.resolve() }
  }

  /** Every step between a schema result and the handler is a microtask, so a task later they have all run. */
  function afterPendingWork() {
    return new Promise((resolve) => setTimeout(resolve))
  }

  test('starts no mutation after middleware’s own answer has ended', async () => {
    const validation = heldValidation()
    const handler = vi.fn()
    let downstream: Promise<Response> | undefined

    const routes = defineRoutes([index('home')])
    const handle = createDocumentHandler(routes, {
      home: {
        middleware: [
          (_args, next) => {
            downstream = next()
            return new Response(null, { status: 202 })
          },
        ],
        actions: { save: action({ input: validation.input, handler }) },
        default: () => null,
      },
    })

    const response = await handle(post('/', await actionOf(routes, 'home', 'save')))
    expect(response.status).toBe(202)
    expect(response.headers.has('X-Waypoint-Action-Result')).toBe(false)

    await validation.checking
    validation.release()

    expect((await downstream!).status).toBe(500)
    expect(handler).not.toHaveBeenCalled()
  })

  test('starts no mutation after the client disconnects', async () => {
    const validation = heldValidation()
    const handler = vi.fn()

    const routes = defineRoutes([index('home')])
    const handle = createDocumentHandler(routes, {
      home: { actions: { save: action({ input: validation.input, handler }) }, default: () => null },
    })

    const disconnect = new AbortController()
    const base = post('/', await actionOf(routes, 'home', 'save'))
    const pending = handle(new Request(base, { signal: disconnect.signal }))

    await validation.checking
    disconnect.abort(new Error('Disconnected'))
    await expect(pending).rejects.toBe(disconnect.signal.reason)

    validation.release()
    await afterPendingWork()

    expect(handler).not.toHaveBeenCalled()
  })
})

describe('action identity', () => {
  const archive = (owner: string) => ({ archive: action({ input: z.undefined(), handler: () => owner }) })

  const routes = defineRoutes([layout('projects', [index('overview'), route('settings', 'settings')])])
  const handle = createDocumentHandler(routes, {
    projects: { actions: archive('layout'), default: ({ children }) => children },
    overview: { actions: archive('index'), default: () => null },
    settings: { actions: archive('settings'), default: () => null },
  })

  test('a layout and an index that share a URL each run their own action', async () => {
    const layoutAction = await handle(post('/', await actionOf(routes, 'projects', 'archive')))
    const indexAction = await handle(post('/', await actionOf(routes, 'overview', 'archive')))

    expect(await layoutAction.json()).toEqual({ data: 'layout' })
    expect(await indexAction.json()).toEqual({ data: 'index' })
  })

  test('an action of a reused file belongs to the occurrence that named it', async () => {
    const routes = defineRoutes([layout('shared', [index('shared'), route('settings', 'shared')])])
    const handle = createDocumentHandler(routes, {
      shared: { actions: archive('saved'), default: () => null },
    })
    const indexNode = routes.find((node) => node.kind === 'index')!
    const identity = actionIdentity(await actionOwnerId(routes, indexNode), 'archive')

    expect(await (await handle(post('/', identity))).json()).toEqual({ data: 'saved' })
    expect((await handle(post('/settings', identity))).status).toBe(404)
  })

  test.each([
    ['an undeclared name', 'overview', 'missing'],
    ['an inherited property', 'overview', 'toString'],
    ['a route outside the matched chain', 'settings', 'archive'],
  ])('rejects %s', async (_case, file, name) => {
    const response = await handle(post('/', await actionOf(routes, file, name)))

    expect(response.status).toBe(404)
  })

  describe('from a page that an earlier manifest rendered', () => {
    const earlier = defineRoutes([layout('projects', [index('overview')])])
    const modules = {
      account: { actions: archive('account'), default: () => null },
      projects: { actions: archive('layout'), default: ({ children }: { children: ReactNode }) => children },
      filters: { actions: archive('filters'), default: ({ children }: { children: ReactNode }) => children },
      overview: { actions: archive('index'), default: () => null },
    }

    test('still runs its own route’s action after other routes move it to a new position', async () => {
      // The overview was node 1. Now the projects layout is, and it declares an action with the same name.
      const later = defineRoutes([route('account', 'account'), layout('projects', [index('overview')])])
      const response = await createDocumentHandler(
        later,
        modules,
      )(post('/', await actionOf(earlier, 'overview', 'archive')))

      expect(await response.json()).toEqual({ data: 'index' })
    })

    test('runs no action once its route has a new ancestry', async () => {
      // The overview was node 1. Now a new layout is, and it declares an action with the same name.
      const later = defineRoutes([layout('projects', [layout('filters', [index('overview')])])])
      const response = await createDocumentHandler(
        later,
        modules,
      )(post('/', await actionOf(earlier, 'overview', 'archive')))

      expect(response.status).toBe(404)
    })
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
  const save = actionOf(routes, 'home', 'save')

  test('trusts the browser’s same-origin check when a proxy rewrites the Host', async () => {
    handler.mockClear()
    const request = post('/', await save, { saved: true }, { Origin: 'https://app.example' })

    expect((await handle(request)).status).toBe(200)
    expect(handler).toHaveBeenCalledOnce()
  })

  test('compares only the host without fetch metadata, since a proxy that terminates TLS can change the scheme', async () => {
    handler.mockClear()
    const request = post('/', await save, { saved: true }, { Origin: 'http://example.com', 'Sec-Fetch-Site': '' })

    expect((await handle(request)).status).toBe(200)
    expect(handler).toHaveBeenCalledOnce()
  })

  test('rejects a body larger than 1 MiB before route middleware runs', async () => {
    guard.mockClear()

    const response = await handle(post('/', await save, 'x'.repeat(1024 * 1024)))

    expect(response.status).toBe(413)
    expect(guard).toHaveBeenCalledOnce()
  })

  test.each([
    ['from another site', 403, { 'Sec-Fetch-Site': 'cross-site' }],
    ['from another origin', 403, { Origin: 'https://attacker.example', 'Sec-Fetch-Site': '' }],
    ['from an opaque origin', 403, { Origin: 'null', 'Sec-Fetch-Site': '' }],
    ['with a form content type', 415, { 'Content-Type': 'application/x-www-form-urlencoded' }],
    ['with a malformed identity', 400, { 'X-Waypoint-Action': 'save' }],
  ])('rejects a request %s before route middleware runs', async (_case, status, headers) => {
    guard.mockClear()
    const response = await handle(post('/', await save, {}, headers))

    expect(response.status).toBe(status)
    expect(guard).toHaveBeenCalledOnce()
    expect(handler).not.toHaveBeenCalled()
  })

  test('application middleware can inspect a clone and leave the validated body available to the action', async () => {
    const read = vi.fn()
    const saveAction = action({
      input: z.object({ saved: z.boolean() }),
      async handler(input, { request }) {
        return { input, body: await request.text() }
      },
    })
    const app = createDocumentHandler(
      routes,
      { home: { actions: { save: saveAction }, default: () => null } },
      createDefaultStore,
      [
        async ({ request }) => {
          read(await request.clone().json())
        },
      ],
    )
    const body = { saved: true }
    const answer = await app(post('/', await save, body))
    expect(read).toHaveBeenCalledWith(body)
    expect(await answer.json()).toEqual({ data: { input: body, body: JSON.stringify(body) } })
  })

  test('rejects a body that isn’t JSON', async () => {
    const request = new Request(post('/', await save), { body: '{' })

    expect((await handle(request)).status).toBe(400)
    expect(handler).not.toHaveBeenCalled()
  })

  test('rejects a POST without an action identity', async () => {
    expect((await handle(post('/', null, {}))).status).toBe(400)
  })

  test('accepts a client that sends neither fetch metadata nor an origin', async () => {
    const request = post('/', await save, { saved: true }, { Origin: '', 'Sec-Fetch-Site': '' })

    expect(await (await handle(request)).json()).toEqual({ data: undefined })
    expect(handler).toHaveBeenCalledWith({ saved: true }, expect.anything())
  })

  test('GET and HEAD render the page without running an action', async () => {
    handler.mockClear()
    const headers = { 'X-Waypoint-Action': await save }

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

    const response = await pages(post('/', await save, {}))

    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET, HEAD')
  })

  test('rejects an action whose route inputs fail validation', async () => {
    const app = await projectsApp()

    const response = await app.handle(post('/projects/BAD', app.rename, { name: 'x' }, { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(400)
    expect(app.events).toEqual([])
  })
})
