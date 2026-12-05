import type { ParsedInputs, PendingProps, RequestMiddleware, RequestMiddlewareArgs } from '../modules/module-types'
import type { PromiseReader } from '../modules/promise-reader'
import type { RequestContext } from '../request-context'
import type { RouteMatch } from '../routing/match-routes'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { BoundModule, DocumentState, DocumentStore, ModuleTable } from './module-binding'
import type { RoutePresentation } from './module-runtime'

import { releaseQueries } from '../internal/query-cache'
import { createRequestContext } from '../request-context'
import { createRouteMatcher } from '../routing/match-routes'
import { bindMiddleware, readMiddleware, runMiddleware } from './middleware'
import { bindModules } from './module-binding'
import { prepareRouteModules } from './module-runtime'
import { waitForRequestWork } from './request-work'
import { InvalidRouteInput, readSearch, resolveRouteInputs } from './route-inputs'
import { htmlHeaders, statusDocument } from './status-document'

/** The matched routes, inputs, and store for this request, plus the signals the renderer waits on. */
export interface MatchedDocument {
  reader: PromiseReader
  rawInputs: PendingProps
  /** Aborts when the renderer finishes selecting views or when the response ends. */
  selectionSignal: AbortSignal
  /** An unowned failure can still choose the HTTP status before the HTML shell is sent. */
  rootFailure: Promise<null>
  initialState: DocumentState
  routes: RoutePresentation[]
  store: DocumentStore
  /** Server-only values that middleware set. Managed component loaders read them too. */
  context: RequestContext
  /** Wake suspended routes so they can read their current selections. */
  waitForChange(): Promise<void>
}

export interface RenderLifetime {
  /** Aborts on disconnect, a rendering failure, or the end of the response body. */
  signal: AbortSignal
  /** Log the rendering error and stop any work still running for the response. */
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
 * The outgoing body owns loader work through its last byte, including deferred Flight data
 * sent after the HTML renderer is ready. End that work on EOF, stream failure or cancellation.
 */
function responseBody(stream: ReadableStream<Uint8Array>, signal: AbortSignal, responseWork: AbortController) {
  const reader = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal }).getReader()

  function endResponseWork(reason?: unknown) {
    reader.releaseLock()
    responseWork.abort(reason)
  }

  return new ReadableStream<Uint8Array>({
    /** Forward each chunk. A read failure or the end of the stream also ends the loader's work for this response. */
    async pull(controller) {
      try {
        const { done, value } = await reader.read()
        if (!done) {
          controller.enqueue(value)
          return
        }

        controller.close()
        endResponseWork()
      } catch (error) {
        controller.error(error)
        endResponseWork(error)
      }
    },

    /** Canceling the response body must also abort the loaders, even if the incoming request is still connected. */
    cancel(reason) {
      const canceled = reader.cancel(reason)
      endResponseWork(reason)

      return canceled
    },
  })
}

/** Keep the status and headers. The copy's headers can change even if the original's are immutable. */
function withoutBody(response: Response) {
  void response.body?.cancel().catch(() => {})
  return new Response(null, response)
}

/**
 * Loaders may keep producing Flight data after React finishes choosing views, so they use the response signal.
 * Selections have a separate signal that can end earlier. A disconnect or the end of the response stops both.
 */
function startRequest(incoming: Request) {
  const responseWork = new AbortController()
  const selectionWork = new AbortController()
  const responseSignal = AbortSignal.any([incoming.signal, responseWork.signal])
  const selectionSignal = AbortSignal.any([responseSignal, selectionWork.signal])

  // A hosting adapter may wrap the incoming Request. Clone the bodyless GET before attaching the response signal.
  const request = new Request(incoming.clone(), {
    signal: responseSignal,
    referrer: incoming.referrer,
    referrerPolicy: incoming.referrerPolicy,
  })

  const lifetime: RenderLifetime = {
    signal: responseSignal,
    finishSelections: () => selectionWork.abort(),
    onError(error) {
      if (responseSignal.aborted) return

      console.error(error)
      responseWork.abort(new Error('Document rendering failed.'))
    },
  }

  /**
   * Keep loaders running until the response body ends. HEAD gets the status and headers without a body. If
   * rendering failed after it returned a response, answer with a 500 page instead.
   */
  function deliver(response: Response, isHead: boolean) {
    if (responseSignal.aborted) {
      // Rendering can return a body after the caller disconnects or React reports a fatal error.
      void response.body?.cancel(responseSignal.reason).catch(() => {})
      incoming.signal.throwIfAborted()

      const failure = statusDocument(500)
      return isHead ? withoutBody(failure) : failure
    }

    // With no body to stream, loader work can end immediately.
    if (isHead || !response.body) {
      responseWork.abort()
      return withoutBody(response)
    }

    return new Response(responseBody(response.body, responseSignal, responseWork), response)
  }

  return { request, selectionSignal, lifetime, deliver, endResponseWork: () => responseWork.abort() }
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

    return middleware.map((run) => bindMiddleware(run, fileArgs))
  })
}

/**
 * Serve GET and HEAD requests. Application middleware runs first, then route matching and input validation, then
 * the middleware of each matched route. The store and loaders start only after every middleware continues.
 * Renderers share module execution, failure ownership and request cleanup.
 */
export function createRequestHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  createStore: (route: RouteState, snapshot?: undefined, context?: RequestContext) => DocumentStore,
  render: RenderDocument,
  applicationMiddleware: readonly RequestMiddleware[] = [],
) {
  const matchRoutes = createRouteMatcher(routes)
  const bindings = bindModules(routes, modules)
  const checkedApplicationMiddleware = readMiddleware(applicationMiddleware, 'The application middleware module')

  return async (incoming: Request): Promise<Response> => {
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    incoming.signal.throwIfAborted()

    const isHead = incoming.method === 'HEAD'
    const { pathname, search } = new URL(incoming.url)
    const { request, selectionSignal, lifetime, deliver, endResponseWork } = startRequest(incoming)
    const { middleware: middlewareContext, loaders: loaderContext, seal: sealContext } = createRequestContext()
    const args = { request, context: middlewareContext }

    // Waits race the incoming signal. A render failure also aborts the lifetime signal, but that isn't a
    // cancellation.
    const { signal } = incoming

    /** Match and validate the URL, then run the matched routes' middleware around the page. */
    async function routeStep(): Promise<Response> {
      const match = matchRoutes(pathname)
      if (!match) return statusDocument(404)

      let rawInputs: PendingProps
      let inputs: Map<string, ParsedInputs>

      try {
        rawInputs = { params: match.params, search: readSearch(search) }
        const validation = resolveRouteInputs(match.chain, bindings, rawInputs)
        inputs = validation instanceof Promise ? await waitForRequestWork(validation, signal) : validation
        signal.throwIfAborted()
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof InvalidRouteInput) return statusDocument(400)

        console.error(error)
        return statusDocument(500)
      }

      // Every schema has finished, so route middleware checks the same parsed inputs its loader receives.
      const steps = routeMiddleware(match.chain, bindings, inputs, args)
      return runMiddleware(steps, () => pageStep(match, rawInputs, inputs), signal)
    }

    /** Every middleware has continued, so seal the context. Then start the matched loaders together and render. */
    async function pageStep(match: RouteMatch, rawInputs: PendingProps, inputs: ReadonlyMap<string, ParsedInputs>) {
      // Middleware answered without waiting for next(), and that response has already ended. This response is never
      // sent, so start no store or loaders for it.
      if (lifetime.signal.aborted) return statusDocument(500)

      sealContext()

      // HEAD gets the status a GET would have before rendering. It needs no store or loaders.
      if (isHead) return new Response(null, { status: 200, headers: htmlHeaders })

      // Initialize the store with the matched destination's pattern.
      const { pattern } = match.chain.at(-1)!
      const store = createStore({ pathname, pattern }, undefined, loaderContext)
      const initialState = store.getState()

      // Deferred loader fields can still use RTK Query after selections finish, so its state is reset only when the
      // response ends. If the renderer samples the store after the reset, the reset adds nothing to send: Waypoint
      // never delivers removed cache entries or RTK Query bookkeeping.
      lifetime.signal.addEventListener('abort', () => releaseQueries(store), { once: true })

      const loaderArgs = { request, params: match.params, store, context: loaderContext }
      const routeModules = prepareRouteModules(match.chain, bindings, inputs, loaderArgs, selectionSignal)
      const document: MatchedDocument = {
        ...routeModules,
        initialState,
        store,
        rawInputs,
        selectionSignal,
        context: loaderContext,
      }

      let response: Response | null

      try {
        response = await render(document, lifetime, request)
      } catch (error) {
        if (signal.aborted) throw error

        lifetime.onError(error)
        return statusDocument(500)
      }

      // No route can present the failure. End the loaders' work now instead of when the 500 page is sent.
      if (!response) {
        endResponseWork()
        return statusDocument(500)
      }

      return response
    }

    const steps = checkedApplicationMiddleware.map((middleware) => bindMiddleware(middleware, args))

    const response = await runMiddleware(steps, routeStep, signal)
    return deliver(response, isHead)
  }
}
