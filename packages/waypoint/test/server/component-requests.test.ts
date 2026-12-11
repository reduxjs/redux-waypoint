import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { RequestMiddleware } from '../../src'
import type { ComponentDataModule } from '../../src/server/component-loaders'
import type { ComponentDocument, ComponentEndpoint } from '../../src/server/request'
import type { DocumentStore } from '../../src/store'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { describe, expect, test, vi } from 'vitest'
import { z } from 'zod'

import { createContextKey, defineRoutes, layout, route } from '../../src'
import { releaseQueries } from '../../src/internal/query-cache'
import { componentLoaders } from '../../src/server/component-loaders'
import {
  browserLoadableComponents,
  readComponentCall,
  readRefreshComponents,
} from '../../src/server/component-requests'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore, defineStore } from '../../src/store'
import { deferred } from '../helpers/async'

vi.mock('../../src/internal/query-cache', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/internal/query-cache')>()
  return { ...original, releaseQueries: vi.fn(original.releaseQueries) }
})

const projectMembers = 'components/ProjectMembers.tsx'
const projectNotes = 'components/Project Notes.tsx'
const notesWithoutProps = 'components/RecentNotes.tsx'

/** Only components that declare a `props` schema can load from the browser. */
const admitted = { loader: () => ({}), props: z.object({}) }
const loadable = browserLoadableComponents(
  new Map([
    [projectMembers, { data: admitted }],
    [projectNotes, { data: admitted }],
    [notesWithoutProps, { data: { loader: admitted.loader } }],
  ]),
)

describe('browser-loadable component registration', () => {
  test('admits only modules that export a loader and their own props schema', () => {
    const loader = vi.fn()
    const schema = Object.assign(vi.fn(), { '~standard': z.object({})['~standard'] })
    const inheritedProps = Object.assign(Object.create({ props: schema }), { loader })
    const modules = new Map<string, { data: ComponentDataModule }>([
      ['WithProps', { data: { props: schema, loader } }],
      ['ServerOnly', { data: { loader } }],
      ['SelectOnly', { data: { select: () => ({}) } }],
      ['InheritedProps', { data: inheritedProps }],
    ])

    expect([...browserLoadableComponents(modules)]).toEqual(['WithProps'])
    expect(loader).not.toHaveBeenCalled()
    expect(schema).not.toHaveBeenCalled()
  })

  test.each([
    ['undefined', undefined],
    ['null', null],
    ['missing metadata', {}],
    ['unsupported version', { '~standard': { version: 2, validate() {} } }],
    ['non-function validator', { '~standard': { version: 1, validate: 'invalid' } }],
  ] as const)('rejects a malformed props export at registration (%s)', (_case, props) => {
    const data = { props, loader: () => ({}) }
    // @ts-expect-error An untyped or forwarded props export may not be a schema.
    expect(() => browserLoadableComponents(new Map([['Card.tsx', { data }]]))).toThrow(
      'Managed component "Card.tsx" must export props as a Standard Schema V1 validator.',
    )
  })

  test('a valid props schema requires an exported loader function', () => {
    const data = { props: z.object({}) }

    expect(() => browserLoadableComponents(new Map([['Card.tsx', { data }]]))).toThrow(
      'Managed component "Card.tsx" exports props but has no loader to run with them.',
    )
  })
})

type ComponentRequestOptions = {
  file?: string | undefined
  props?: string | undefined
  method?: string
  headers?: Record<string, string> | undefined
}

/**
 * A component request as the browser sends it: a same-origin GET of the page's URL that names the component and its
 * props in URI-encoded headers. An empty header value leaves that header out.
 */
function componentRequest(
  path: string,
  { file = projectMembers, props = '{}', method = 'GET', headers = {} }: ComponentRequestOptions = {},
) {
  const request = new Request(new URL(path, 'https://example.com'), {
    method,
    headers: {
      Accept: 'text/x-component',
      'Sec-Fetch-Site': 'same-origin',
      'X-Waypoint-Component': encodeURIComponent(file),
      'X-Waypoint-Component-Props': encodeURIComponent(props),
      ...headers,
    },
  })

  for (const [name, value] of Object.entries(headers)) {
    if (value === '') request.headers.delete(name)
  }

  return request
}

/** Read a call that the checks should refuse, and return the error page they answer with. */
function refusalOf(request: Request) {
  const call = readComponentCall(request, loadable)
  if (!(call instanceof Response)) throw new Error(`Expected an error page, got ${JSON.stringify(call)}`)

  return call
}

/** Props whose encoded header value is exactly `length` characters long. */
function propsOfEncodedLength(length: number) {
  const padding = length - encodeURIComponent('{"note":""}').length
  return `{"note":"${'a'.repeat(padding)}"}`
}

function refreshRequest(header: string | null) {
  const headers: Record<string, string> = header === null ? {} : { 'X-Waypoint-Refresh-Components': header }
  return new Request('https://example.com/projects/alpha', { headers })
}

const refreshing = (entries: unknown) => refreshRequest(encodeURIComponent(JSON.stringify(entries)))

function captureErrorLog() {
  return vi.spyOn(console, 'error').mockImplementation(() => {})
}

describe('readComponentCall', () => {
  test('reads the named component and the caller props in their normalized form', () => {
    const props = '{"zeta":[1,{"b":2,"a":1}],"offset":-0,"alpha":"x"}'

    expect(readComponentCall(componentRequest('/projects/alpha', { props }), loadable)).toEqual({
      file: projectMembers,
      caller: '{"alpha":"x","offset":0,"zeta":[1,{"a":1,"b":2}]}',
    })
  })

  test('decodes a filename that needed URI encoding to travel in a header', () => {
    const request = componentRequest('/projects/alpha', { file: projectNotes, props: '{"limit":5}' })

    expect(request.headers.get('X-Waypoint-Component')).toBe('components%2FProject%20Notes.tsx')
    expect(readComponentCall(request, loadable)).toEqual({ file: projectNotes, caller: '{"limit":5}' })
  })

  test.each(['POST', 'PUT', 'HEAD'])('answers a %s with 405, since only a GET loads a component', (method) => {
    const response = refusalOf(componentRequest('/projects/alpha', { method }))

    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('GET')
  })

  test.each([
    { name: 'fetch metadata from another site', headers: { 'Sec-Fetch-Site': 'cross-site' } },
    { name: 'fetch metadata from a sibling subdomain', headers: { 'Sec-Fetch-Site': 'same-site' } },
    {
      name: 'an Origin from another site and no fetch metadata',
      headers: { 'Sec-Fetch-Site': '', Origin: 'https://attacker.example' },
    },
    { name: 'an opaque Origin and no fetch metadata', headers: { 'Sec-Fetch-Site': '', Origin: 'null' } },
  ])('answers a request with $name with 403', ({ headers }) => {
    expect(refusalOf(componentRequest('/projects/alpha', { headers })).status).toBe(403)
  })

  test('checks the origin before saying whether a component exists', () => {
    const request = componentRequest('/projects/alpha', {
      file: 'components/Unknown.tsx',
      headers: { 'Sec-Fetch-Site': 'cross-site' },
    })

    expect(refusalOf(request).status).toBe(403)
  })

  test('accepts a same-origin request without fetch metadata, as older browsers send it', () => {
    const request = componentRequest('/projects/alpha', {
      headers: { 'Sec-Fetch-Site': '', Origin: 'https://example.com' },
    })

    expect(readComponentCall(request, loadable)).toEqual({ file: projectMembers, caller: '{}' })
  })

  test('accepts headers up to 4096 characters and answers longer ones with 431', () => {
    // The limit counts encoded characters, and the slash encodes as three.
    const longestName = 'components/' + 'A'.repeat(4096 - encodeURIComponent('components/').length)

    expect(readComponentCall(componentRequest('/', { props: propsOfEncodedLength(4096) }), loadable)).toMatchObject({
      file: projectMembers,
    })
    expect(refusalOf(componentRequest('/', { props: propsOfEncodedLength(4097) })).status).toBe(431)

    // A name of the longest allowed length reaches the loadable check. One character more doesn't.
    expect(refusalOf(componentRequest('/', { file: longestName })).status).toBe(404)
    expect(refusalOf(componentRequest('/', { file: longestName + 'A' })).status).toBe(431)
  })

  test.each([
    { name: 'a file that no component has', file: 'components/Unknown.tsx' },
    { name: 'a component without a props schema', file: notesWithoutProps },
    { name: 'a route module', file: 'routes/project.tsx' },
  ])('answers a request for $name with 404', ({ file }) => {
    expect(refusalOf(componentRequest('/projects/alpha', { file })).status).toBe(404)
  })

  test('answers a filename with malformed URI encoding with 404', () => {
    const request = componentRequest('/projects/alpha', { headers: { 'X-Waypoint-Component': 'components%2' } })

    expect(refusalOf(request).status).toBe(404)
  })

  test.each([
    { name: 'no props header', headers: { 'X-Waypoint-Component-Props': '' } },
    { name: 'props with malformed URI encoding', headers: { 'X-Waypoint-Component-Props': '%7B%2' } },
    { name: 'props that are not JSON', props: '{"limit":' },
    { name: 'props that are an array', props: '[1,2]' },
    { name: 'props that are null', props: 'null' },
    { name: 'props that are a string', props: '"alpha"' },
    { name: 'props that name a prop Waypoint supplies', props: '{"data":{"members":[]}}' },
    { name: 'props with children, which only a caller passes', props: '{"children":"Injected"}' },
  ])('answers $name with 400', ({ props, headers }) => {
    expect(refusalOf(componentRequest('/projects/alpha', { props, headers })).status).toBe(400)
  })
})

describe('readRefreshComponents', () => {
  test('reads each shown component with its caller props in their normalized form', () => {
    const request = refreshing([
      [projectMembers, '{"role":"owner","limit":5}'],
      [projectNotes, '{}'],
    ])

    expect(readRefreshComponents(request, loadable)).toEqual([
      { file: projectMembers, caller: '{"limit":5,"role":"owner"}' },
      { file: projectNotes, caller: '{}' },
    ])
  })

  test.each([
    { name: 'no header', header: null },
    { name: 'malformed URI encoding', header: '%5B%5' },
    { name: 'a value that is not JSON', header: encodeURIComponent('[["components/ProjectMembers.tsx"') },
    { name: 'a JSON value that is not a list', header: encodeURIComponent(`{"${projectMembers}":"{}"}`) },
    {
      name: 'a value over 4096 characters',
      header: encodeURIComponent(JSON.stringify([[projectMembers, propsOfEncodedLength(4096)]])),
    },
  ])('reads no components from $name', ({ header }) => {
    expect(readRefreshComponents(refreshRequest(header), loadable)).toEqual([])
  })

  test('skips entries that are not loadable or well formed, and keeps the rest', () => {
    const request = refreshing([
      ['components/Unknown.tsx', '{}'],
      [notesWithoutProps, '{}'],
      [projectMembers, '{"role":"owner"}'],
      [projectMembers],
      [projectMembers, '{}', 'extra'],
      projectMembers,
      [42, '{}'],
      [projectMembers, { role: 'owner' }],
      [projectMembers, '{"role":'],
      [projectMembers, '["owner"]'],
      [projectMembers, '{"retry":true}'],
      [projectMembers, '{"children":"Injected"}'],
      [projectNotes, '{"limit":5}'],
    ])

    expect(readRefreshComponents(request, loadable)).toEqual([
      { file: projectMembers, caller: '{"role":"owner"}' },
      { file: projectNotes, caller: '{"limit":5}' },
    ])
  })
})

describe('a component request to the request handler', () => {
  const viewer = createContextKey<string>('viewer')

  /** The component reports what its loader received, so a test can see the inputs that reached it. */
  const members: ComponentDataModule = {
    props: z.object({ role: z.string() }),
    loader: ({ params, search, props, context }) => ({ viewer: context.get(viewer), params, search, props }),
  }

  type AppOptions = { endpoint?: boolean; applicationMiddleware?: RequestMiddleware[] }

  /**
   * A project page whose layout signs the viewer in from a header. The component endpoint answers with the JSON of
   * the component's loader data, where a real endpoint would render the component.
   */
  function projectsApp({ endpoint = true, applicationMiddleware = [] }: AppOptions = {}) {
    const events: string[] = []
    const documents: ComponentDocument[] = []
    const createStore = vi.fn(createDefaultStore)
    const routeLoader = vi.fn(() => ({ name: 'Alpha' }))
    const renderPage = vi.fn(async () => new Response('The project page'))

    const render = vi.fn<ComponentEndpoint['render']>(async (call, document, lifetime, request) => {
      events.push('component')
      documents.push(document)

      const { store, context, rawInputs, selectionSignal, reader } = document
      const start = componentLoaders({ request, store, context }, rawInputs, selectionSignal, reader)
      const readiness = start(call.file, members, call.caller).current()
      lifetime.finishSelections()

      if (readiness.status !== 'ready') throw new Error(`Expected ready data, got ${readiness.status}`)
      return Response.json(readiness.fields.data)
    })

    const observe =
      (name: string): RequestMiddleware =>
      async (_args, next) => {
        events.push(`${name} before`)
        await next()
        events.push(`${name} after`)
      }

    const signIn: RequestMiddleware = ({ request, context }) => {
      const name = request.headers.get('X-Viewer')
      if (!name) return Response.redirect(new URL('/sign-in', request.url), 303)
      if (name === 'Eve') return new Response('Members only', { status: 403 })

      context.set(viewer, name)
    }

    const modules = {
      shell: { middleware: [signIn, observe('shell')], default: () => null },
      project: {
        params: z.object({ id: z.string().regex(/^[a-z]+$/) }),
        middleware: [observe('project')],
        loader: routeLoader,
        default: () => null,
      },
    }

    const handle = createRequestHandler({
      routes: defineRoutes([layout('shell', [route('projects/:id', 'project')])]),
      modules,
      createStore,
      render: renderPage,
      middleware: [observe('app'), ...applicationMiddleware],
      components: endpoint ? { loadable, render } : undefined,
    })

    return { handle, events, documents, createStore, routeLoader, renderPage, render }
  }

  /** A component request from a signed-in viewer. */
  function asViewer(path: string, name: string, options: ComponentRequestOptions = {}) {
    return componentRequest(path, { ...options, headers: { 'X-Viewer': name, ...options.headers } })
  }

  test('loads only the component, after application and route middleware, with the route’s raw inputs', async () => {
    const app = projectsApp()

    const response = await app.handle(asViewer('/projects/alpha?tab=members', 'Ada', { props: '{"role":"owner"}' }))

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      viewer: 'Ada',
      params: { id: 'alpha' },
      search: { tab: 'members' },
      props: { role: 'owner' },
    })
    expect(app.events).toEqual([
      'app before',
      'shell before',
      'project before',
      'component',
      'project after',
      'shell after',
      'app after',
    ])
    expect(app.routeLoader).not.toHaveBeenCalled()
    expect(app.renderPage).not.toHaveBeenCalled()
  })

  test('gives the component a new store for the page’s route that no route loader has seeded', async () => {
    const app = projectsApp()
    const route = { pathname: '/projects/alpha', pattern: '/projects/:id' }

    await app.handle(asViewer('/projects/alpha', 'Ada', { props: '{"role":"owner"}' }))
    await app.handle(asViewer('/projects/alpha', 'Ada', { props: '{"role":"owner"}' }))

    const [first, second] = app.documents.map((document) => document.store)
    expect(first).not.toBe(second)
    expect(first!.getState()).toEqual(createDefaultStore(route).getState())
    expect(app.createStore).toHaveBeenNthCalledWith(1, route, undefined, app.documents[0]!.context)
    expect(app.routeLoader).not.toHaveBeenCalled()
  })

  test('releases the component store’s queries when the response body ends', async () => {
    const app = projectsApp()

    const response = await app.handle(asViewer('/projects/alpha', 'Ada', { props: '{"role":"owner"}' }))
    const store = app.documents[0]!.store as DocumentStore

    expect(releaseQueries).not.toHaveBeenCalledWith(store)

    await response.text()
    expect(releaseQueries).toHaveBeenCalledWith(store)
  })

  /**
   * A project page whose members component has an asynchronous props schema that the test settles by hand. The
   * component's loader requests the members with RTK Query. The endpoint renders the component and answers with an
   * open body, as a Flight stream that waits on the component does.
   */
  function slowSchemaApp() {
    const upstream: string[] = []
    const api = createApi({
      reducerPath: 'membersApi',
      baseQuery: fakeBaseQuery(),
      endpoints: (build) => ({
        getMembers: build.query<string[], string>({
          queryFn(role) {
            upstream.push(role)
            return { data: ['Ada'] }
          },
        }),
      }),
    })

    const createMembersStore = defineStore({
      reducer: { [api.reducerPath]: api.reducer },
      middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(api.middleware),
      apis: [api],
    })

    /** The request's store, with the members API's types, so the loader can dispatch its endpoints. */
    let store: ReturnType<typeof createMembersStore> | undefined
    const createStore: typeof createMembersStore = (...args) => {
      store = createMembersStore(...args)
      return store
    }

    const requests: Promise<unknown>[] = []
    const validation = deferred<StandardSchemaV1.Result<unknown>>()
    const loader = vi.fn<NonNullable<ComponentDataModule['loader']>>(({ props }) => {
      requests.push(store!.dispatch(api.endpoints.getMembers.initiate(String(props.role))))
      return {}
    })
    const slowMembers: ComponentDataModule = {
      props: { '~standard': { version: 1, vendor: 'test', validate: () => validation.promise } },
      loader,
    }

    const render = vi.fn<ComponentEndpoint['render']>(async (call, document, _lifetime, request) => {
      const { store, context, rawInputs, selectionSignal, reader } = document
      const start = componentLoaders({ request, store, context }, rawInputs, selectionSignal, reader)
      start(call.file, slowMembers, call.caller).current()

      return new Response(new ReadableStream())
    })

    const handle = createRequestHandler({
      routes: defineRoutes([route('projects/:id', 'project')]),
      modules: { project: { default: () => null } },
      createStore,
      render: async () => new Response('The project page'),
      components: { loadable, render },
    })

    return {
      handle,
      validation,
      loader,
      upstream,
      requests,
      store: () => store!,
      runningQueries: () => store!.dispatch(api.util.getRunningQueriesThunk()),
    }
  }

  test('starts the loader once an asynchronous props schema admits the props while the response is open', async () => {
    const app = slowSchemaApp()

    const response = await app.handle(componentRequest('/projects/alpha', { props: '{"role":"owner"}' }))
    expect(app.loader).not.toHaveBeenCalled()

    app.validation.resolve({ value: { role: 'owner' } })
    await app.validation.promise
    await Promise.all(app.requests)

    expect(app.loader).toHaveBeenCalledOnce()
    expect(app.upstream).toEqual(['owner'])

    await response.body!.cancel()
  })

  type EndResponse = (response: Response, client: AbortController) => unknown

  test.each<{ name: string; end: EndResponse }>([
    { name: 'its body is canceled', end: (response) => response.body!.cancel() },
    { name: 'the client disconnects', end: (_response, client) => client.abort() },
  ])('starts no loader or RTK Query request when $name while the props schema runs', async ({ end }) => {
    const app = slowSchemaApp()
    const client = new AbortController()
    const request = new Request(componentRequest('/projects/alpha', { props: '{"role":"owner"}' }), {
      signal: client.signal,
    })

    const response = await app.handle(request)
    await end(response, client)
    expect(releaseQueries).toHaveBeenCalledWith(app.store())

    app.validation.resolve({ value: { role: 'owner' } })
    // The check that admits the props was attached to this promise first, so it has run once this await resumes.
    await app.validation.promise

    expect(app.loader).not.toHaveBeenCalled()
    expect(app.upstream).toEqual([])
    expect(app.store().getState().membersApi.queries).toEqual({})
    expect(app.runningQueries()).toEqual([])
  })

  test('turns a middleware redirect into a 204 that names it, since fetch can’t follow it visibly', async () => {
    const app = projectsApp()

    const response = await app.handle(componentRequest('/projects/alpha', { props: '{"role":"owner"}' }))

    expect(response.status).toBe(204)
    expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/sign-in')
    expect(response.headers.get('Location')).toBeNull()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.text()).toBe('')
    expect(app.render).not.toHaveBeenCalled()
  })

  test.each(['returns', 'throws'])(
    'application middleware %s a visible redirect before loading a component',
    async (mode) => {
      const app = projectsApp({
        applicationMiddleware: [
          () => {
            const redirect = Response.redirect('https://example.com/sign-in', 302)
            if (mode === 'throws') throw redirect
            return redirect
          },
        ],
      })
      const response = await app.handle(componentRequest('/projects/alpha'))

      expect(response.status).toBe(204)
      expect(response.headers.get('X-Waypoint-Redirect')).toBe('https://example.com/sign-in')
      expect(response.headers.has('Location')).toBe(false)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(app.events).toEqual(['app before', 'app after'])
      expect(app.render).not.toHaveBeenCalled()
      expect(app.routeLoader).not.toHaveBeenCalled()
    },
  )

  test('a short-circuited component denial is never stored, even by a CDN', async () => {
    const app = projectsApp({
      applicationMiddleware: [
        () =>
          new Response('Forbidden', {
            status: 403,
            headers: { 'Cache-Control': 'public', 'CDN-Cache-Control': 'max-age=600' },
          }),
      ],
    })
    const response = await app.handle(componentRequest('/projects/alpha'))

    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Forbidden')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.has('CDN-Cache-Control')).toBe(false)
    expect(app.createStore).not.toHaveBeenCalled()
  })

  test('passes a middleware denial through without loading the component', async () => {
    const app = projectsApp()

    const response = await app.handle(asViewer('/projects/alpha', 'Eve', { props: '{"role":"owner"}' }))

    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Members only')
    expect(app.createStore).not.toHaveBeenCalled()
    expect(app.render).not.toHaveBeenCalled()
  })

  test.each([
    { name: 'invalid route params', path: '/projects/42', status: 400 },
    { name: 'no matching route', path: '/teams/alpha', status: 404 },
  ])('answers a request with $name before route middleware or the component run', async ({ path, status }) => {
    const app = projectsApp()

    const response = await app.handle(asViewer(path, 'Ada', { props: '{"role":"owner"}' }))

    expect(response.status).toBe(status)
    expect(app.events).toEqual(['app before', 'app after'])
    expect(app.render).not.toHaveBeenCalled()
  })

  test('is never stored, whatever cache policy middleware chose for the page', async () => {
    const app = projectsApp({
      applicationMiddleware: [
        async (_args, next) => {
          const response = await next()
          response.headers.set('Cache-Control', 'public, max-age=600')
          response.headers.set('CDN-Cache-Control', 'max-age=3600')
          response.headers.set('Expires', 'Thu, 01 Jan 2099 00:00:00 GMT')
          response.headers.set('Vary', 'Cookie')
        },
      ],
    })

    const response = await app.handle(asViewer('/projects/alpha', 'Ada', { props: '{"role":"owner"}' }))

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('CDN-Cache-Control')).toBeNull()
    expect(response.headers.get('Expires')).toBeNull()
    expect(response.headers.get('Vary')).toBe('Cookie')
  })

  test('answers 500 when the component endpoint fails', async () => {
    const errorLog = captureErrorLog()

    try {
      const app = projectsApp()
      const failure = new Error('database password is hunter2')
      app.render.mockRejectedValueOnce(failure)

      const response = await app.handle(asViewer('/projects/alpha', 'Ada', { props: '{"role":"owner"}' }))

      expect(response.status).toBe(500)
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(await response.text()).not.toContain('hunter2')
      expect(errorLog).toHaveBeenCalledWith(failure)
    } finally {
      errorLog.mockRestore()
    }
  })

  test.each([
    { name: 'a cross-site request', options: { headers: { 'Sec-Fetch-Site': 'cross-site' } }, status: 403 },
    { name: 'a component without a props schema', options: { file: notesWithoutProps }, status: 404 },
    { name: 'malformed props', options: { props: '{"role":' }, status: 400 },
  ])('answers $name before route middleware runs', async ({ options, status }) => {
    const app = projectsApp()

    const response = await app.handle(asViewer('/projects/alpha', 'Ada', options))

    expect(response.status).toBe(status)
    expect(app.events).toEqual(['app before', 'app after'])
    expect(app.render).not.toHaveBeenCalled()
  })

  test('answers 404 before route middleware runs when the application has no component endpoint', async () => {
    const app = projectsApp({ endpoint: false })

    const response = await app.handle(asViewer('/projects/alpha', 'Ada', { props: '{"role":"owner"}' }))

    expect(response.status).toBe(404)
    expect(app.events).toEqual(['app before', 'app after'])
    expect(app.renderPage).not.toHaveBeenCalled()
  })

  test('leaves a page request without the component header to the page renderer', async () => {
    const app = projectsApp()

    const response = await app.handle(
      new Request('https://example.com/projects/alpha', { headers: { 'X-Viewer': 'Ada' } }),
    )

    expect(await response.text()).toBe('The project page')
    expect(app.routeLoader).toHaveBeenCalledOnce()
    expect(app.render).not.toHaveBeenCalled()
  })
})
