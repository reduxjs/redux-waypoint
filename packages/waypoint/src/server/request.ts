import type { RequestErrorReporter, RequestMiddleware } from '../modules/module-types'
import type { DocumentRendering, RequestContext } from '../request-context'
import type { RouteMatch } from '../routing/match-routes'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { ActionRequest, FormSubmission } from './actions'
import type { ApiBindings, ApiLoader, ApiOptions } from './api-routes'
import type { ComponentCall } from './component-requests'
import type { MatchedRoute } from './matched-route'
import type { MiddlewareStep } from './middleware'
import type { BoundModule, DocumentStore, ModuleTable } from './module-binding'
import type { ActiveRequest } from './request-lifetime'
import type { ComponentEndpoint, PageApplication, RenderDocument } from './request-page'

import { actionHeader } from '../actions/protocol'
import { componentHeader } from '../modules/component-protocol'
import { createRequestContext, documentAttributes, documentNonce, documentRendering } from '../request-context'
import { createRouteMatcher } from '../routing/match-routes'
import { collectActionOwnerIds, readActionRequest, runAction, withSeeOther, withVisibleRedirect } from './actions'
import { apiRouteRequest, bindApiRoutes, runApiLoader } from './api-routes'
import { readComponentCall } from './component-requests'
import { requestReporter } from './error-reporting'
import { resolveMatchedRoute } from './matched-route'
import { bindMiddleware, readMiddleware, runMiddleware } from './middleware'
import { bindModules } from './module-binding'
import { startRequest } from './request-lifetime'
import { renderComponent, renderPage } from './request-page'
import { bodyHeaders } from './response-headers'
import { readSearch } from './route-inputs'
import { statusDocument } from './status-document'

export type { RenderLifetime } from './request-lifetime'
export type { ComponentDocument, ComponentEndpoint, MatchedDocument, RenderDocument } from './request-page'

type StoreFactory = (route: RouteState, snapshot?: undefined, context?: RequestContext) => DocumentStore

interface Application {
  matchRoutes: ReturnType<typeof createRouteMatcher>
  api: ApiBindings | undefined
  pages: Pages | (() => Promise<Pages>)
  createStore: StoreFactory
  middleware: readonly RequestMiddleware[]
  pageResponse: RequestOptions['pageResponse']
}

interface Pages extends PageApplication {
  bindings: ReadonlyMap<string, BoundModule>
  createStore: StoreFactory
  middleware: readonly RequestMiddleware[]
  components: ComponentEndpoint | undefined
  allowedMethods: readonly string[]
}

type Pass = { work: ActiveRequest; request: Request; context: ReturnType<typeof createRequestContext> }

function startPass(
  work: ActiveRequest,
  request: Request,
  dispatch: (request: Request) => Promise<Response>,
  rendering: DocumentRendering,
  nonce?: string,
): Pass {
  const context = createRequestContext()

  context.middleware.set(documentRendering, rendering)
  context.middleware.set(documentAttributes, {})
  context.middleware.set(documentNonce, nonce)
  context.middleware.set(apiRouteRequest, { request, dispatch })

  return { work, request, context }
}

/**
 * A page that answers a form submission shows the page a GET would, so its middleware, loaders and renderer read a GET
 * of the same URL without the submitted body. The copy keeps the other headers, such as cookies, `Origin` and
 * `Sec-Fetch-Site`.
 */
function asPageRequest(request: Request) {
  const headers = new Headers(request.headers)
  for (const name of bodyHeaders) headers.delete(name)

  return new Request(request.url, {
    headers,
    signal: request.signal,
    referrer: request.referrer,
    referrerPolicy: request.referrerPolicy,
  })
}

/** A native form identifies itself only after middleware continues and its body passes validation. */
type Caller = 'http' | 'waypoint-fetch' | 'native-form'

type Call =
  | { kind: 'page'; submission?: FormSubmission }
  | { kind: 'action'; actionRequest: ActionRequest }
  | { kind: 'component'; component: ComponentCall; endpoint: ComponentEndpoint }

function runSteps(
  pass: Pass,
  steps: readonly MiddlewareStep[],
  next: () => Response | Promise<Response>,
  failure?: () => Response,
) {
  const { work } = pass
  return runMiddleware(steps, next, {
    failure,
    disconnectSignal: work.disconnectSignal,
    passSignal: pass.request.signal,
    report: work.report,
    applyCachePolicy: work.applyCachePolicy,
  })
}

function runApplicationMiddleware(
  middleware: readonly RequestMiddleware[],
  pass: Pass,
  next: () => Response | Promise<Response>,
  failure?: () => Response,
) {
  const args = { request: pass.request, context: pass.context.middleware }
  const steps = middleware.map((run) => bindMiddleware(run, args))
  return runSteps(pass, steps, next, failure)
}

/** Each matched file runs its middleware once, including on the GET that redisplays an invalid form. */
async function serveMatchedRoute(app: Pages, pass: Pass, route: MatchedRoute, call: Call): Promise<Response> {
  const { work } = pass
  const args = { request: pass.request, context: pass.context.middleware, ...route.rawInputs }
  const steps = route.firstOccurrences.flatMap(({ module }) => {
    const middleware = module.binding.middleware ?? []

    return middleware.map((run) => bindMiddleware(run, args, module.file))
  })

  return runSteps(pass, steps, afterMiddleware)

  async function afterMiddleware() {
    // Middleware may have finished a replacement response while this pass waited to continue.
    if (pass.request.signal.aborted) return statusDocument(500)

    pass.context.seal()

    const context = pass.context.loaders
    const createStore = () => app.createStore(route.state, undefined, context)

    if (call.kind === 'action') {
      const outcome = await runAction(call.actionRequest, {
        requireNoStore: work.requireNoStore,
        report: work.report,
        chain: route.chain,
        actionOwnerIds: await app.actionOwnerIds,
        args: { request: pass.request, context, ...route.rawInputs },
        createStore,
        disconnectSignal: work.disconnectSignal,
      })

      if (outcome instanceof Response) return outcome
      if (work.request.signal.aborted) return statusDocument(500)

      // The GET reuses the match and nonce, but establishes its own authorization and context.
      const { dispatch } = context.get(apiRouteRequest)
      const pagePass = startPass(work, asPageRequest(work.request), dispatch, 'complete', context.get(documentNonce))
      return runApplicationMiddleware(app.middleware, pagePass, () =>
        serveMatchedRoute(app, pagePass, route, { kind: 'page', submission: outcome.invalidSubmission }),
      )
    }

    const page = work.startPage(
      pass.request,
      context,
      createStore,
      call.kind === 'component' ? call.component.file : undefined,
    )
    if (call.kind === 'component') return renderComponent(page, route.rawInputs, call.component, call.endpoint)

    return renderPage(app, page, route, call.submission)
  }
}

function responseForCaller(response: Response, caller: Caller) {
  switch (caller) {
    case 'waypoint-fetch':
      return withVisibleRedirect(response)
    case 'native-form':
      return withSeeOther(response)
    case 'http':
      return response
  }
}

function readRouteSearch(url: URL, match: RouteMatch) {
  try {
    return readSearch(url.search)
  } catch (error) {
    if (!(error instanceof URIError)) throw error

    if (process.env.NODE_ENV === 'development') {
      const pattern = match.chain.at(-1)!.pattern
      console.warn(`[Waypoint] Route "${pattern}" rejected a request (400). Malformed query encoding.`)
    }
  }
}

/** API calls run all matched middleware, then only the leaf loader. They never negotiate a page representation. */
async function serveApiRoute(
  app: Application,
  pass: Pass,
  url: URL,
  match: RouteMatch,
  { loader, middleware }: { loader: ApiLoader; middleware: ApiBindings['middleware'] },
) {
  const { work, request, context } = pass
  const leaf = match.chain.at(-1)!

  function failure() {
    work.requireNoStore()
    return new Response(null, { status: 500 })
  }

  function afterApplication() {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    const search = readRouteSearch(url, match)
    if (!search) return new Response(null, { status: 400 })

    const inputs = { params: match.params, search }
    const args = { request, context: context.middleware, ...inputs }
    const files = new Set(match.chain.map((node) => node.file))
    const steps = [...files].flatMap((file) =>
      (middleware.get(file) ?? []).map((run) => bindMiddleware(run, args, file)),
    )

    function afterMiddleware() {
      if (request.signal.aborted) return failure()

      context.seal()
      const state = { pathname: url.pathname, pattern: leaf.pattern }
      const active = work.startPage(request, context.loaders, () => app.createStore(state, undefined, context.loaders))
      return runApiLoader(leaf.file, loader, inputs, active, failure)
    }

    return runSteps(pass, steps, afterMiddleware, failure)
  }

  const response = await runApplicationMiddleware(app.middleware, pass, afterApplication, failure)
  return work.deliver(response)
}

async function handleRequest(
  incoming: Request,
  app: Application,
  reportError?: RequestErrorReporter,
  apiStack?: readonly number[],
): Promise<Response> {
  incoming.signal.throwIfAborted()

  const url = new URL(incoming.url)

  // In mixed apps, even an early middleware response must follow the right redirect and caching rules.
  // Page-only apps defer matching (undefined). A null match already tells us there is no route.
  const matched = app.api && app.matchRoutes(url.pathname)
  const leaf = matched?.chain.at(-1)
  const loader = leaf && app.api?.loaders.get(leaf.file)

  // A local query must never fall through to page handling. Track matched route IDs along this call chain
  // so changing the search or params can't create an unbounded cycle, and sibling queries remain independent.
  if (apiStack) {
    if (!leaf || !loader) return new Response(null, { status: 404 })
    if (apiStack.includes(leaf.id)) throw new TypeError('Recursive API route query.')
  }

  const work = startRequest(incoming, requestReporter(incoming, reportError))
  const dispatch = (request: Request) =>
    handleRequest(request, app, reportError, loader && leaf ? [...(apiStack ?? []), leaf.id] : [])
  const pass = startPass(work, work.request, dispatch, 'streaming')
  if (matched && loader && app.api) {
    return serveApiRoute(app, pass, url, matched, { loader, middleware: app.api.middleware })
  }

  const componentRequested = incoming.headers.has(componentHeader)
  let caller: Caller = 'http'
  if (componentRequested && incoming.method === 'GET') {
    caller = 'waypoint-fetch'
    work.requireNoStore()
  } else if (!componentRequested && incoming.method === 'POST' && incoming.headers.has(actionHeader)) {
    caller = 'waypoint-fetch'
  }

  const response = await runApplicationMiddleware(app.middleware, pass, async () => {
    const { request } = pass
    const pages = typeof app.pages === 'function' ? await app.pages() : app.pages
    if (!pages.allowedMethods.includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: pages.allowedMethods.join(', ') } })
    }

    if (componentRequested) {
      if (!pages.components) return statusDocument(404)

      const component = readComponentCall(incoming, pages.components.loadable)
      if (component instanceof Response) return component

      return matchAndServe(pages, { kind: 'component', component, endpoint: pages.components }, pass)
    }

    if (request.method !== 'POST') return matchAndServe(pages, { kind: 'page' }, pass)

    // Check the original protocol headers even if middleware changed its own request headers.
    const actionRequest = await readActionRequest(incoming, request)
    if (actionRequest instanceof Response) return actionRequest
    if (actionRequest.answer === 'document') {
      caller = 'native-form'
      work.requireNoStore()
    }

    // Restore the bounded body consumed by validation for route middleware and the handler.
    const submission = new Request(request, {
      body: actionRequest.body,
      referrer: request.referrer,
      referrerPolicy: request.referrerPolicy,
    })
    return matchAndServe(pages, { kind: 'action', actionRequest }, { ...pass, request: submission })
  })

  const answer = work.deliver(responseForCaller(response, caller))
  return app.pageResponse ? app.pageResponse(incoming, answer) : answer

  async function matchAndServe(pages: Pages, call: Call, routePass: Pass) {
    work.disconnectSignal.throwIfAborted()
    const match = matched === undefined ? app.matchRoutes(url.pathname) : matched
    if (!match) return statusDocument(404)

    const search = readRouteSearch(url, match)
    if (!search) return statusDocument(400)

    const route = resolveMatchedRoute(match, url.pathname, search, pages.bindings)
    return serveMatchedRoute(pages, routePass, route, call)
  }
}

interface RequestOptions {
  routes: readonly RouteNode[]
  createStore: StoreFactory
  middleware?: readonly RequestMiddleware[] | undefined
  reportError?: RequestErrorReporter | undefined
  /** The renderer can distinguish page representations even for a response supplied by middleware. */
  pageResponse?: (request: Request, response: Response) => Response
}

export interface PageHandlerOptions {
  modules: ModuleTable
  render: RenderDocument
  components?: ComponentEndpoint | undefined
  /** Route files whose selectors also run in the browser. */
  browserFiles?: ReadonlySet<string> | undefined
}

type RequestHandlerOptions = RequestOptions &
  (PageHandlerOptions | { api: ApiOptions; loadPages(): Promise<PageHandlerOptions> })

/**
 * Application middleware runs before method validation, query decoding and route middleware. Only once all
 * middleware continues can a store, loader, action or component start. An API call skips the page modules entirely.
 */
export function createRequestHandler(options: RequestHandlerOptions) {
  const { routes, createStore, middleware: applicationMiddleware = [], reportError, pageResponse } = options
  if (reportError !== undefined && typeof reportError !== 'function')
    throw new TypeError('The application reportError export must be a function.')

  const matchRoutes = createRouteMatcher(routes)
  const middleware = readMiddleware(applicationMiddleware, 'The application middleware module')
  const api = 'api' in options ? bindApiRoutes(options.api) : undefined
  const pageRoutes = api ? routes.filter(({ file }) => !api.loaders.has(file)) : routes

  function bindPages({ modules, render, components, browserFiles = new Set<string>() }: PageHandlerOptions): Pages {
    const bindings = bindModules(pageRoutes, modules, api?.middleware)
    const acceptsActions = [...bindings.values()].some((module) => module.actions?.size)
    const allowedMethods = acceptsActions ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD']

    return {
      bindings,
      middleware,
      render,
      createStore,
      browserFiles,
      components,
      allowedMethods,
      actionOwnerIds: collectActionOwnerIds(routes, bindings),
    }
  }

  // Concurrent requests share one page import. Later requests take the same synchronous path as page-only apps.
  function deferPages(load: () => Promise<PageHandlerOptions>) {
    let loading: Promise<Pages> | undefined
    return () => {
      loading ??= load().then((options) => {
        app.pages = bindPages(options)
        return app.pages
      })

      return loading
    }
  }

  const app: Application = {
    matchRoutes,
    middleware,
    createStore,
    pageResponse,
    api,
    pages: 'loadPages' in options ? deferPages(options.loadPages) : bindPages(options),
  }

  return (incoming: Request) => handleRequest(incoming, app, reportError)
}
