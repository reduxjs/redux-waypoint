import type {
  ParsedInputs,
  PendingProps,
  RequestErrorReporter,
  RequestMiddleware,
  RequestMiddlewareArgs,
} from '../modules/module-types'
import type { PromiseReader } from '../modules/promise-reader'
import type { DocumentRendering, RequestContext } from '../request-context'
import type { RouteMatch } from '../routing/match-routes'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { ActionCall, FormSubmission } from './actions'
import type { ComponentCall, IsLoadable } from './component-requests'
import type { ReportFailure } from './error-reporting'
import type { BoundModule, DocumentState, DocumentStore, ModuleTable } from './module-binding'
import type { RoutePresentation } from './module-runtime'
import type { PageAnswer, RouteAnswer } from './route-answer'

import { actionHeader } from '../actions/protocol'
import { releaseQueries } from '../internal/query-cache'
import { componentHeader } from '../modules/component-protocol'
import { createPromiseReader } from '../modules/promise-reader'
import { createRequestContext, documentAttributes, documentNonce, documentRendering } from '../request-context'
import { createRouteMatcher } from '../routing/match-routes'
import { nameActionOwners, readActionCall, runAction, withSeeOther, withVisibleRedirect } from './actions'
import { readComponentCall } from './component-requests'
import { requestReporter } from './error-reporting'
import { bindMiddleware, readMiddleware, runMiddleware } from './middleware'
import { bindModules } from './module-binding'
import { presentRouteModules } from './module-runtime'
import { waitForRequestWork } from './request-work'
import { bodyHeaders, setNoStore } from './response-headers'
import { prepareRouteAnswer, withPageOptions } from './route-answer'
import { InvalidRouteInput, readSearch, resolveRouteInputs } from './route-inputs'
import { htmlHeaders, statusDocument } from './status-document'

/** The matched routes, inputs, and store for this request, plus the signals the renderer waits on. */
export interface MatchedDocument {
  reader: PromiseReader
  rawInputs: PendingProps
  /** Aborts when the renderer finishes selecting views, or when the page response ends or middleware discards it. */
  selectionSignal: AbortSignal
  /**
   * Settles when a failure that no ErrorBoundary can show is known, so a document that hasn't sent its HTML shell can
   * still answer 500.
   */
  rootFailure: Promise<null>
  initialState: DocumentState
  routes: RoutePresentation[]
  store: DocumentStore
  /** Server-only values that middleware set. Managed component loaders read them too. */
  context: RequestContext
  /** Wake suspended routes so they can read their current selections. */
  waitForChange(): Promise<void>
  /** The native form submission this page answers because it failed its action's schema. */
  submission?: FormSubmission | undefined
  /** How the page's HTML arrives, as middleware left `documentRendering` when the loaders started. */
  rendering: DocumentRendering
}

export interface RenderLifetime {
  /** Report a failure without ending the page's remaining work. */
  report: ReportFailure
  /**
   * Aborts on disconnect, a rendering failure, the end of the page response's body, or when middleware discards the
   * page response.
   */
  signal: AbortSignal
  /** End rendering after a failure whose original cause has already been reported. */
  failRender(): void
  /** Log the rendering error and stop any work still running for the page. */
  onError(error: unknown): void
  /** Stop observing selections. Deferred loader fields can keep streaming. */
  finishSelections(): void
}

export type RenderDocument = (
  document: MatchedDocument,
  lifetime: RenderLifetime,
  request: Request,
) => Promise<Response | null>

/**
 * What a component the browser asked for loads with: the matched route's raw inputs, the sealed context and a store of
 * its own. No route loader runs for it.
 */
export type ComponentDocument = Pick<MatchedDocument, 'reader' | 'rawInputs' | 'selectionSignal' | 'store' | 'context'>

/** The renderer that answers component requests, and the components the browser may ask for. */
export interface ComponentEndpoint {
  isLoadable: IsLoadable
  render(
    call: ComponentCall,
    component: ComponentDocument,
    lifetime: RenderLifetime,
    request: Request,
  ): Promise<Response>
}

/**
 * A body owns its work through its last byte, including deferred Flight data sent after the HTML renderer is ready.
 * End that work on EOF, stream failure or cancellation. `onRead` runs when the body's consumer first asks for data.
 */
function responseBody(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  work: AbortController,
  onRead?: () => void,
  onFailure?: (error: unknown) => void,
) {
  const reader = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal }).getReader()

  function endWork(reason?: unknown) {
    reader.releaseLock()
    work.abort(reason)
  }

  return new ReadableStream<Uint8Array>(
    {
      /** Forward each chunk. A read failure or the end of the stream also ends the body's work. */
      async pull(controller) {
        onRead?.()

        try {
          const { done, value } = await reader.read()
          if (!done) {
            controller.enqueue(value)
            return
          }

          controller.close()
          endWork()
        } catch (error) {
          if (!signal.aborted) onFailure?.(error)
          controller.error(error)
          endWork(error)
        }
      },

      /** Canceling the body must also abort its work, even if the incoming request is still connected. */
      cancel(reason) {
        const canceled = reader.cancel(reason)
        endWork(reason)

        return canceled
      },
    },
    // Pull only when the consumer reads, so the body never reads ahead and `onRead` reports a real read.
    { highWaterMark: 0 },
  )
}

/** Keep the status and headers. The copy's headers can change even if the original's are immutable. */
function withoutBody(response: Response) {
  void response.body?.cancel().catch(() => {})
  return new Response(null, response)
}

/**
 * Answer with a 500 page in place of a response whose body can't finish. Keep the headers middleware and routes set,
 * such as cookies, security headers and `Vary`, but not those that describe the discarded body. They chose their cache
 * policy for a successful page, so the 500 page drops that policy and is never stored.
 */
function replaceFailedBody(response: Response) {
  void response.body?.cancel().catch(() => {})

  const failure = statusDocument(500)
  for (const [name, value] of response.headers) {
    if (!bodyHeaders.has(name)) failure.headers.append(name, value)
  }
  setNoStore(failure.headers)

  return failure
}

/** Copy a bodyless GET or HEAD request with another signal. A copy with options would otherwise lose the referrer. */
function withSignal(request: Request, signal: AbortSignal) {
  return new Request(request, { signal, referrer: request.referrer, referrerPolicy: request.referrerPolicy })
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

/**
 * A page that fails before it responds keeps the headers its routes chose, as one that fails after it responds does.
 */
function failurePage(answer: PageAnswer) {
  return replaceFailedBody(new Response(null, { headers: answer.headers }))
}

/** The page that answers an invalid form submission reports that the server didn't accept the fields. */
function asInvalidSubmission(response: Response) {
  if (response.status !== 200) return response

  return new Response(response.body, { status: 422, statusText: 'Unprocessable Content', headers: response.headers })
}

/**
 * No cache keeps the response, whatever middleware chose for the page. The page for an invalid submission has the
 * visitor's input, and a page that shows a loader's failure would keep showing it after its cause is gone.
 */
function withoutStorage(response: Response) {
  const headers = new Headers(response.headers)
  setNoStore(headers)

  // The copy keeps the same body stream, so the page still recognizes its own body.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * Middleware uses the response's request, whose signal aborts when the delivered body ends or the caller disconnects.
 * Middleware can still be producing its response after the page ends, for example by proxying a fetch.
 */
function startRequest(incoming: Request, onFailure: (error: unknown) => void) {
  const responseWork = new AbortController()
  const signal = AbortSignal.any([incoming.signal, responseWork.signal])

  // A hosting adapter may wrap the request. For a bodyless request its clone gives us a native Request.
  // Share an upload's stream directly: cloning it would tee it and buffer an unused branch.
  const request = incoming.body
    ? new Request(incoming.url, {
        method: incoming.method,
        headers: incoming.headers,
        body: incoming.body,
        duplex: 'half',
        signal,
        referrer: incoming.referrer,
        referrerPolicy: incoming.referrerPolicy,
      })
    : withSignal(incoming.clone(), signal)

  /** Keep the response's work running until its body ends. HEAD gets the status and headers without a body. */
  function deliver(response: Response, isHead: boolean) {
    if (incoming.signal.aborted) {
      // Rendering can return a body after the caller disconnects.
      void response.body?.cancel(incoming.signal.reason).catch(() => {})
      incoming.signal.throwIfAborted()
    }

    // With no body to stream, the response's work can end immediately.
    if (isHead || !response.body) {
      responseWork.abort()
      return withoutBody(response)
    }

    return new Response(responseBody(response.body, request.signal, responseWork, undefined, onFailure), response)
  }

  return { request, deliver }
}

/**
 * The page's store, loaders and renderer use the page's request. Its work ends with the response, or earlier when the
 * page body ends, middleware discards the page response by canceling its body, or rendering fails. Loaders may keep
 * producing Flight data after React finishes choosing views, so selections have a separate signal that can end
 * earlier.
 */
function startPage(request: Request, report: ReportFailure, componentFile?: string) {
  const pageWork = new AbortController()
  const selectionWork = new AbortController()
  const signal = AbortSignal.any([request.signal, pageWork.signal])
  const selectionSignal = AbortSignal.any([signal, selectionWork.signal])
  let failed = false
  let body: ReadableStream<Uint8Array> | undefined
  let read = false

  function failRender() {
    failed = true
    pageWork.abort(new Error('Document rendering failed.'))
  }

  const lifetime: RenderLifetime = {
    report,
    failRender,
    signal,
    finishSelections: () => selectionWork.abort(),
    onError(error) {
      if (signal.aborted) return

      report(error, componentFile ? { phase: 'render', file: componentFile } : { phase: 'render' })
      failRender()
    },
  }

  return {
    request: withSignal(request, signal),
    selectionSignal,
    lifetime,
    end: () => pageWork.abort(),
    isRenderAbort: (error: unknown) => failed && signal.reason === error,

    /**
     * The page body owns the page's work. A page response without a body ends it now. If rendering already failed,
     * the body can't finish, so middleware sees the `failure` page instead.
     */
    respond(response: Response, failure = () => statusDocument(500)) {
      if (failed) {
        void response.body?.cancel().catch(() => {})
        return failure()
      }

      if (!response.body) {
        pageWork.abort()
        return response
      }

      body = responseBody(response.body, signal, pageWork, () => {
        read = true
      })
      return new Response(body, response)
    },

    /**
     * Whether rendering failed after the page answered and `response` sends the page body, which can't finish.
     * Middleware that wraps the body has already locked or read it. A pipe releases its lock when the body fails, so a
     * body that was read also counts as sent.
     */
    sendsFailedBody(response: Response) {
      return failed && body !== undefined && (response.body === body || body.locked || read)
    },
  }
}

/** Bind each distinct matched file's middleware to that file's validated inputs, from root to leaf. */
function routeMiddleware(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  inputsByFile: ReadonlyMap<string, ParsedInputs>,
  args: RequestMiddlewareArgs,
) {
  // Like its loader, a file that occurs more than once in the matched chain runs its middleware once.
  const files = new Set(chain.map(({ file }) => file))

  return [...files].flatMap((file) => {
    const fileArgs = { ...args, ...inputsByFile.get(file)! }
    const middleware = bindings.get(file)!.middleware ?? []

    return middleware.map((run) => bindMiddleware(run, fileArgs, file))
  })
}

/**
 * One run of the middleware chain: its request and the context its middleware sets. An invalid native form submission
 * has a second pass, for a GET of the same URL.
 */
type Pass = { request: Request; context: ReturnType<typeof createRequestContext> }

/** Start a pass with the document rendering that its middleware can change. */
function startPass(request: Request, rendering: DocumentRendering, nonce?: string): Pass {
  const context = createRequestContext()
  context.middleware.set(documentRendering, rendering)
  context.middleware.set(documentAttributes, {})
  context.middleware.set(documentNonce, nonce)

  return { request, context }
}

/** The route that matched the URL, with its raw and parsed inputs. */
type MatchedRoute = { match: RouteMatch; rawInputs: PendingProps; inputs: ReadonlyMap<string, ParsedInputs> }

/**
 * Serve GET and HEAD requests with a page, and POST requests with an action. A GET that names a managed component
 * loads only that component, under the page's route. Application middleware runs first, then route matching and input
 * validation, then the middleware of each matched route. The store and loaders, the action, or the component start
 * only after every middleware continues. Renderers share module execution, failure ownership and request cleanup.
 * `browserFiles` names the route files whose selectors also run in the browser.
 */
export function createRequestHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  createStore: (route: RouteState, snapshot?: undefined, context?: RequestContext) => DocumentStore,
  render: RenderDocument,
  applicationMiddleware: readonly RequestMiddleware[] = [],
  components?: ComponentEndpoint,
  browserFiles: ReadonlySet<string> = new Set(),
  reportError?: RequestErrorReporter,
) {
  if (reportError !== undefined && typeof reportError !== 'function')
    throw new TypeError('The application reportError export must be a function.')
  const matchRoutes = createRouteMatcher(routes)
  const bindings = bindModules(routes, modules)
  const checkedApplicationMiddleware = readMiddleware(applicationMiddleware, 'The application middleware module')

  // An application without actions answers POST like any other unsupported method, without reading its body.
  const acceptsActions = [...bindings.values()].some((module) => module.actions?.size)
  const allowed = acceptsActions ? ['GET', 'HEAD', 'POST'] : ['GET', 'HEAD']
  const actionOwners = nameActionOwners(routes, bindings)

  return async (incoming: Request): Promise<Response> => {
    incoming.signal.throwIfAborted()
    const report = requestReporter(incoming, reportError)

    // Capture the fetch protocol from the incoming headers. Application middleware can answer before any validation.
    const componentRequested = incoming.headers.has(componentHeader)
    const actionFetch = !componentRequested && incoming.method === 'POST' && incoming.headers.has(actionHeader)
    const isHead = incoming.method === 'HEAD'
    const { pathname, search } = new URL(incoming.url)

    // A native form identifies its action in the body. Keep ordinary HTTP semantics until next() reads it.
    let nativeSubmission = false

    // Set once every middleware has continued and the page starts.
    let page: ReturnType<typeof startPage> | undefined

    const { request, deliver } = startRequest(incoming, (error) => {
      // A render failure already reported its cause before aborting the page stream.
      if (!page?.isRenderAbort(error)) report(error, { phase: 'response' })
    })

    // Waits race the incoming signal. The response's signal also aborts when an answer that didn't wait for the page
    // ends, but that isn't a cancellation.
    const { signal } = incoming

    // Set when a route loader failed for the page, whether an ErrorBoundary shows the failure or the page answers 500.
    let loaderFailed = false
    let nonceDocument = false

    /** Run the application middleware for one pass, around matching the route and running its middleware. */
    function runPass(pass: Pass, routeStep: (args: RequestMiddlewareArgs) => Response | Promise<Response>) {
      const args = { request: pass.request, context: pass.context.middleware }
      const steps = checkedApplicationMiddleware.map((middleware) => bindMiddleware(middleware, args))

      return runMiddleware(steps, () => routeStep(args), signal, pass.request.signal, report)
    }

    /** Match and validate the URL. */
    async function matchRoute(): Promise<MatchedRoute | Response> {
      const match = matchRoutes(pathname)
      if (!match) return statusDocument(404)

      try {
        const rawInputs = { params: match.params, search: readSearch(search) }
        const validation = resolveRouteInputs(match.chain, bindings, rawInputs, (error, file) => {
          if (!signal.aborted) report(error, { phase: 'inputs', file })
        })
        const inputs = validation instanceof Promise ? await waitForRequestWork(validation, signal) : validation
        signal.throwIfAborted()

        return { match, rawInputs, inputs }
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof InvalidRouteInput) return statusDocument(400)

        return statusDocument(500)
      }
    }

    /** Run the matched routes' middleware around `last`. They check the same parsed inputs their loaders receive. */
    function runRouteMiddleware(route: MatchedRoute, args: RequestMiddlewareArgs, last: () => Promise<Response>) {
      const steps = routeMiddleware(route.match.chain, bindings, route.inputs, args)

      return runMiddleware(steps, last, signal, args.request.signal, report)
    }

    /** Every middleware has continued, so seal the context and run the action with a store for this request. */
    async function actionStep(call: ActionCall, pass: Pass, route: MatchedRoute) {
      // Middleware answered without waiting for next(), and that response has already ended.
      if (pass.request.signal.aborted) return statusDocument(500)

      pass.context.seal()

      const { pattern } = route.match.chain.at(-1)!

      return runAction(call, {
        report,
        chain: route.match.chain,
        owners: await actionOwners,
        bindings,
        inputsByFile: route.inputs,
        args: { request: pass.request, context: pass.context.loaders },
        createStore: () => createStore({ pathname, pattern }, undefined, pass.context.loaders),
        showInvalid: (submission) => showInvalid(route, submission, pass.context.loaders),
        signal,
      })
    }

    /**
     * Every middleware has continued, so seal the context and load the component with a store of its own. Its loader
     * sees the route's raw inputs, as during a page render, but no route loader runs. The component's response owns its
     * work through its last byte, like a page's.
     */
    async function componentStep(
      { call, endpoint }: { call: ComponentCall; endpoint: ComponentEndpoint },
      pass: Pass,
      route: MatchedRoute,
    ) {
      // Middleware answered without waiting for next(), and that response has already ended.
      if (pass.request.signal.aborted) return statusDocument(500)

      pass.context.seal()

      page = startPage(pass.request, report, call.file)
      const { selectionSignal, lifetime } = page
      const context = pass.context.loaders

      const { pattern } = route.match.chain.at(-1)!
      const store = createStore({ pathname, pattern }, undefined, context)
      lifetime.signal.addEventListener('abort', () => releaseQueries(store), { once: true })

      const document = { reader: createPromiseReader(), rawInputs: route.rawInputs, selectionSignal, store, context }

      let response: Response
      try {
        response = await endpoint.render(call, document, lifetime, page.request)
      } catch (error) {
        if (signal.aborted) throw error

        lifetime.onError(error)
        return statusDocument(500)
      }

      return page.respond(response)
    }

    /**
     * Answer a native submission that failed its action's schema with the page, as a GET of the same URL. The
     * application and route middleware run again for that GET, with a new request context, so the page is shown only
     * to someone who can read it. The action doesn't run again. The URL is the same, so the match and inputs are too.
     */
    async function showInvalid(route: MatchedRoute, submission: FormSubmission, actionContext: RequestContext) {
      // Middleware answered without waiting for next(), and that response has already ended.
      if (request.signal.aborted) return statusDocument(500)

      // A browser that submits a form natively may have JavaScript off, so the page arrives complete.
      const pass = startPass(asPageRequest(request), 'complete', actionContext.get(documentNonce))

      return runPass(pass, (args) => runRouteMiddleware(route, args, () => pageStep(pass, route, submission)))
    }

    /**
     * Every middleware has continued, so seal the context. Then prepare the response and render the page. A form
     * submission that failed its action's schema renders the page with its issues and preserved fields.
     *
     * The status and headers can't change once the response starts, and a route loader can choose them or answer in
     * place of the page. So the matched loaders start together, and the page waits for all their top-level results
     * before it responds, but not for the deferred fields inside them. HEAD prepares the same way and answers with the
     * status and headers a document would have, without rendering. A failure that only rendering reveals, such as a
     * deferred field's, isn't reflected.
     */
    async function pageStep(pass: Pass, route: MatchedRoute, submission?: FormSubmission) {
      // Middleware answered without waiting for next(), and that response has already ended. This response is never
      // sent, so start no store or loaders for it.
      if (pass.request.signal.aborted) return statusDocument(500)

      pass.context.seal()

      const { match, rawInputs, inputs } = route

      page = startPage(pass.request, report)
      const { selectionSignal, lifetime } = page
      const context = pass.context.loaders

      // Initialize the store with the matched destination's pattern. The state from before the loaders is what
      // hydration compares the delivered state with.
      const { pattern } = match.chain.at(-1)!
      const store = createStore({ pathname, pattern }, undefined, context)
      const initialState = store.getState()

      // Deferred loader fields can still use RTK Query after selections finish, so its state is reset only when the
      // page ends. If the renderer samples the store after the reset, the reset adds nothing to send: Waypoint
      // never delivers removed cache entries or RTK Query bookkeeping.
      lifetime.signal.addEventListener('abort', () => releaseQueries(store), { once: true })

      const loaderArgs = { request: page.request, params: match.params, store, context }
      const preparation = prepareRouteAnswer(match.chain, bindings, inputs, loaderArgs, report)

      let answer: RouteAnswer

      try {
        answer = await waitForRequestWork(preparation.answer, lifetime.signal)
      } catch (error) {
        // The page ended first, so nothing sends a Response that a loader answers with later.
        preparation.discard()
        if (signal.aborted) throw error

        lifetime.onError(error)
        return statusDocument(500)
      }

      // A route's native Response answers in place of the page, so nothing renders. The loaders share the page's
      // request, and the Response's body may still depend on its signal, so like a page body it owns the page's work
      // until it ends. A Response without a body, such as a redirect, ends that work now.
      if (answer.kind === 'response') return page.respond(answer.response)

      loaderFailed = answer.failed

      // The loaders' deferred work stops with the page's, and preparation already observed their deferred fields.
      if (isHead) {
        page.end()
        if (answer.unshownFailure) return failurePage(answer)

        return withPageOptions(protectDocument(new Response(null, { headers: htmlHeaders })), answer)
      }

      const routeModules = presentRouteModules(
        match.chain,
        bindings,
        inputs,
        answer.outcomes,
        loaderArgs,
        preparation.reader,
        selectionSignal,
        await actionOwners,
        browserFiles,
        report,
      )
      const document: MatchedDocument = {
        ...routeModules,
        reader: preparation.reader,
        initialState,
        store,
        rawInputs,
        selectionSignal,
        context,
        submission,
        rendering: context.get(documentRendering),
      }

      let response: Response | null

      try {
        response = await render(document, lifetime, page.request)
      } catch (error) {
        if (signal.aborted) throw error

        lifetime.onError(error)
        return failurePage(answer)
      }

      // No route can present the failure. End the loaders' work now instead of when the 500 page is sent.
      if (!response) {
        page.end()
        return failurePage(answer)
      }

      // An invalid submission's page keeps the renderer's status, which becomes 422, with the routes' headers.
      const answered = withPageOptions(protectDocument(response), submission ? { headers: answer.headers } : answer)

      return page.respond(submission ? asInvalidSubmission(answered) : answered, () => failurePage(answer))

      /** Middleware sees the same cache restriction on next() that the final document must carry. */
      function protectDocument(rendered: Response) {
        if (
          context.get(documentNonce) !== undefined &&
          rendered.headers.get('Content-Type')?.split(';')[0] === 'text/html'
        ) {
          nonceDocument = true
          return withoutStorage(rendered)
        }

        return rendered
      }
    }

    const pass = startPass(request, 'streaming')
    const response = await runPass(pass, async (args) => {
      if (!allowed.includes(request.method)) {
        return new Response(null, { status: 405, headers: { Allow: allowed.join(', ') } })
      }

      let component: { call: ComponentCall; endpoint: ComponentEndpoint } | undefined
      let action: ActionCall | undefined
      let routePass = pass
      if (componentRequested) {
        if (!components) return statusDocument(404)
        const call = readComponentCall(incoming, components.isLoadable)
        if (call instanceof Response) return call
        component = { call, endpoint: components }
      } else if (request.method === 'POST') {
        // Validate the incoming protocol headers even if middleware changed its own request headers.
        const call = await readActionCall(incoming, request)
        if (call instanceof Response) return call
        action = call
        nativeSubmission = call.answer === 'document'

        // Validation consumed the stream. Route middleware and the handler receive its bounded, validated body.
        routePass = {
          ...pass,
          request: new Request(request, {
            body: call.body,
            referrer: request.referrer,
            referrerPolicy: request.referrerPolicy,
          }),
        }
      }

      const route = await matchRoute()
      if (route instanceof Response) return route

      return runRouteMiddleware(route, { ...args, request: routePass.request }, () => {
        if (component) return componentStep(component, pass, route)

        return action ? actionStep(action, routePass, route) : pageStep(pass, route)
      })
    })

    // The browser's fetch can't follow a redirect either, and no cache keeps the answer, whatever middleware chose for
    // the page.
    if (componentRequested && incoming.method === 'GET') {
      const answer = withoutStorage(withVisibleRedirect(response))
      return deliver(page?.sendsFailedBody(answer) ? replaceFailedBody(answer) : answer, false)
    }

    // Waypoint's fetch can't follow an action's redirect. A native form submission follows it with a GET.
    if (actionFetch) return deliver(withVisibleRedirect(response), false)

    let answer = nativeSubmission ? withSeeOther(response) : response

    // Middleware can replace the cache headers or wrap a page's bytes in a new stream after next(). Keep
    // invalid submissions, failed pages and nonce-bearing documents out of caches at delivery too. An
    // application that answers in place of the renderer keeps its own response policy.
    if (nativeSubmission || loaderFailed || (nonceDocument && (isHead || answer.body))) answer = withoutStorage(answer)

    // Rendering failed after the page responded, so a response that sends the page body can't finish. Any other
    // response keeps the body that middleware chose, including the 500 page that pageStep answers with when rendering
    // fails before the page responds.
    if (page?.sendsFailedBody(answer)) return deliver(replaceFailedBody(answer), isHead)

    return deliver(answer, isHead)
  }
}
