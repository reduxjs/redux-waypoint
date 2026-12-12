import type { RequestErrorReporter, RequestMiddleware } from '../modules/module-types'
import type { DocumentRendering, RequestContext } from '../request-context'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { ActionRequest, FormSubmission } from './actions'
import type { ComponentCall } from './component-requests'
import type { MatchedRoute } from './matched-route'
import type { BoundModule, DocumentStore, ModuleTable } from './module-binding'
import type { ActiveRequest } from './request-lifetime'
import type { ComponentEndpoint, PageApplication, RenderDocument } from './request-page'

import { actionHeader } from '../actions/protocol'
import { componentHeader } from '../modules/component-protocol'
import { createRequestContext, documentAttributes, documentNonce, documentRendering } from '../request-context'
import { createRouteMatcher } from '../routing/match-routes'
import { collectActionOwnerIds, readActionRequest, runAction, withSeeOther, withVisibleRedirect } from './actions'
import { readComponentCall } from './component-requests'
import { requestReporter } from './error-reporting'
import { resolveMatchedRoute } from './matched-route'
import { bindMiddleware, readMiddleware, runMiddleware } from './middleware'
import { bindModules } from './module-binding'
import { startRequest } from './request-lifetime'
import { renderComponent, renderPage } from './request-page'
import { waitForRequestWork } from './request-work'
import { bodyHeaders } from './response-headers'
import { InvalidRouteInput } from './route-inputs'
import { statusDocument } from './status-document'

export type { RenderLifetime } from './request-lifetime'
export type { ComponentDocument, ComponentEndpoint, MatchedDocument, RenderDocument } from './request-page'

type StoreFactory = (route: RouteState, snapshot?: undefined, context?: RequestContext) => DocumentStore

interface Application extends PageApplication {
  bindings: ReadonlyMap<string, BoundModule>
  matchRoutes: ReturnType<typeof createRouteMatcher>
  createStore: StoreFactory
  middleware: readonly RequestMiddleware[]
  components: ComponentEndpoint | undefined
  allowedMethods: readonly string[]
}

type Pass = { request: Request; context: ReturnType<typeof createRequestContext> }

function startPass(request: Request, rendering: DocumentRendering, nonce?: string): Pass {
  const context = createRequestContext()

  context.middleware.set(documentRendering, rendering)
  context.middleware.set(documentAttributes, {})
  context.middleware.set(documentNonce, nonce)

  return { request, context }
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

async function matchRoute(
  app: Application,
  url: URL,
  { disconnectSignal, report }: ActiveRequest,
): Promise<MatchedRoute | Response> {
  const match = app.matchRoutes(url.pathname)
  if (!match) return statusDocument(404)

  try {
    const validation = resolveMatchedRoute(match, url, app.bindings, (error, file) => {
      if (!disconnectSignal.aborted) report(error, { phase: 'inputs', file })
    })
    const route = await waitForRequestWork(validation, disconnectSignal)
    disconnectSignal.throwIfAborted()

    return route
  } catch (error) {
    disconnectSignal.throwIfAborted()
    if (!(error instanceof InvalidRouteInput)) return statusDocument(500)

    if (process.env.NODE_ENV === 'development') error.warn(match)
    return statusDocument(400)
  }
}

function runApplicationMiddleware(app: Application, work: ActiveRequest, pass: Pass, next: () => Promise<Response>) {
  const args = { request: pass.request, context: pass.context.middleware }
  const steps = app.middleware.map((middleware) => bindMiddleware(middleware, args))

  return runMiddleware(steps, next, {
    disconnectSignal: work.disconnectSignal,
    passSignal: pass.request.signal,
    report: work.report,
    applyCachePolicy: work.applyCachePolicy,
  })
}

/** Each matched file checks its own parsed inputs once, including on the GET that redisplays an invalid form. */
async function serveMatchedRoute(
  app: Application,
  work: ActiveRequest,
  pass: Pass,
  route: MatchedRoute,
  call: Call,
): Promise<Response> {
  const steps = route.firstOccurrences.flatMap(({ module }) => {
    const { file, binding, inputs } = module
    const args = { request: pass.request, context: pass.context.middleware, ...inputs }
    const middleware = binding.middleware ?? []

    return middleware.map((run) => bindMiddleware(run, args, file))
  })

  return runMiddleware(steps, afterMiddleware, {
    disconnectSignal: work.disconnectSignal,
    passSignal: pass.request.signal,
    report: work.report,
    applyCachePolicy: work.applyCachePolicy,
  })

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
        args: { request: pass.request, context },
        createStore,
        disconnectSignal: work.disconnectSignal,
      })

      if (outcome instanceof Response) return outcome
      if (work.request.signal.aborted) return statusDocument(500)

      // The GET reuses the match and nonce, but establishes its own authorization and context.
      const pagePass = startPass(asPageRequest(work.request), 'complete', context.get(documentNonce))
      return runApplicationMiddleware(app, work, pagePass, () =>
        serveMatchedRoute(app, work, pagePass, route, { kind: 'page', submission: outcome.invalidSubmission }),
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

/** Application middleware sees the untouched request. Only its continuation validates the call and matches the route. */
async function handleRequest(
  incoming: Request,
  app: Application,
  reportError?: RequestErrorReporter,
): Promise<Response> {
  incoming.signal.throwIfAborted()

  const url = new URL(incoming.url)
  const work = startRequest(incoming, requestReporter(incoming, reportError))
  const componentRequested = incoming.headers.has(componentHeader)
  let caller: Caller = 'http'
  if (componentRequested && incoming.method === 'GET') {
    caller = 'waypoint-fetch'
    work.requireNoStore()
  } else if (!componentRequested && incoming.method === 'POST' && incoming.headers.has(actionHeader)) {
    caller = 'waypoint-fetch'
  }

  const pass = startPass(work.request, 'streaming')
  const response = await runApplicationMiddleware(app, work, pass, async () => {
    const { request } = pass
    if (!app.allowedMethods.includes(request.method)) {
      return new Response(null, { status: 405, headers: { Allow: app.allowedMethods.join(', ') } })
    }

    if (componentRequested) {
      if (!app.components) return statusDocument(404)

      const component = readComponentCall(incoming, app.components.loadable)
      if (component instanceof Response) return component

      return matchAndServe({ kind: 'component', component, endpoint: app.components }, pass)
    }

    if (request.method !== 'POST') return matchAndServe({ kind: 'page' }, pass)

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
    return matchAndServe({ kind: 'action', actionRequest }, { ...pass, request: submission })
  })

  return work.deliver(responseForCaller(response, caller))

  async function matchAndServe(call: Call, routePass: Pass) {
    const route = await matchRoute(app, url, work)
    if (route instanceof Response) return route

    return serveMatchedRoute(app, work, routePass, route, call)
  }
}

interface RequestHandlerOptions {
  routes: readonly RouteNode[]
  modules: ModuleTable
  createStore: StoreFactory
  render: RenderDocument
  middleware?: readonly RequestMiddleware[] | undefined
  components?: ComponentEndpoint | undefined
  /** Route files whose selectors also run in the browser. */
  browserFiles?: ReadonlySet<string> | undefined
  reportError?: RequestErrorReporter | undefined
}

/**
 * Serve GET and HEAD requests with a page, and POST requests with an action. A GET that names a managed component
 * loads only that component, under the page's route. Application middleware runs first, then route matching and input
 * validation, then the middleware of each matched route. The store and loaders, the action, or the component start
 * only after every middleware continues. Renderers share module execution, failure ownership and request cleanup.
 */
export function createRequestHandler({
  routes,
  modules,
  createStore,
  render,
  middleware: applicationMiddleware = [],
  components,
  browserFiles = new Set<string>(),
  reportError,
}: RequestHandlerOptions) {
  if (reportError !== undefined && typeof reportError !== 'function')
    throw new TypeError('The application reportError export must be a function.')

  const matchRoutes = createRouteMatcher(routes)
  const bindings = bindModules(routes, modules)
  const middleware = readMiddleware(applicationMiddleware, 'The application middleware module')

  const acceptsActions = [...bindings.values()].some((module) => module.actions?.size)
  const allowedMethods = acceptsActions ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD']

  const app: Application = {
    matchRoutes,
    bindings,
    middleware,
    render,
    createStore,
    browserFiles,
    components,
    allowedMethods,
    actionOwnerIds: collectActionOwnerIds(routes, bindings),
  }

  return (incoming: Request) => handleRequest(incoming, app, reportError)
}
