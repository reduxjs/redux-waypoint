import type { ParsedInputs, PendingProps } from '../modules/module-types'
import type { PromiseReader } from '../modules/promise-reader'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { DocumentState, DocumentStore, ModuleTable } from './module-binding'
import type { RoutePresentation } from './module-runtime'

import { releaseQueries } from '../internal/query-cache'
import { createRouteMatcher } from '../routing/match-routes'
import { bindModules } from './module-binding'
import { prepareRouteModules } from './module-runtime'
import { waitForRequestWork } from './request-work'
import { InvalidRouteInput, readSearch, resolveRouteInputs } from './route-inputs'

const htmlHeaders = { 'Content-Type': 'text/html; charset=utf-8' }
const statusMessages = { 400: 'Bad Request', 404: 'Not Found', 500: 'Internal Server Error' }

type ErrorStatus = keyof typeof statusMessages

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

/** Return a short HTML error page, or just its status and headers for HEAD. */
function statusDocument(status: ErrorStatus, isHead = false) {
  if (isHead) return new Response(null, { status, headers: htmlHeaders })

  const message = statusMessages[status]
  const body = `<!DOCTYPE html><html><head><meta charSet="utf-8"/></head><body><h1>${message}</h1></body></html>`

  return new Response(body, { status, headers: htmlHeaders })
}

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

/**
 * Loaders may keep producing Flight data after React finishes choosing views, so they use the response signal.
 * Selections have a separate signal that can end earlier. A disconnect or the end of the response stops both.
 */
function startDocumentRequest(incoming: Request) {
  const responseWork = new AbortController()
  const selectionWork = new AbortController()
  const responseSignal = AbortSignal.any([incoming.signal, responseWork.signal])
  const selectionSignal = AbortSignal.any([responseSignal, selectionWork.signal])

  // A hosting adapter may wrap the incoming Request. Clone the bodyless GET before attaching the loader signal.
  const loaderRequest = new Request(incoming.clone(), {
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
   * Keep loaders running until the response body ends. A missing response or a fatal render error gets a 500
   * page.
   */
  function deliver(response: Response | null) {
    if (responseSignal.aborted) {
      // Rendering can return a body after the caller disconnects or React reports a fatal error.
      void response?.body?.cancel(responseSignal.reason).catch(() => {})
      incoming.signal.throwIfAborted()
      return statusDocument(500)
    }

    // With no body to stream, loader work can end immediately.
    if (!response?.body) {
      responseWork.abort()
      return response ?? statusDocument(500)
    }

    return new Response(responseBody(response.body, responseSignal, responseWork), response)
  }

  return { loaderRequest, selectionSignal, lifetime, deliver }
}

/** Match before allocating a store. Renderers share module execution, failure ownership and request cleanup. */
export function createRequestHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  createStore: (route: RouteState) => DocumentStore,
  render: RenderDocument,
) {
  const matchRoutes = createRouteMatcher(routes)
  const bindings = bindModules(routes, modules)

  return async (request: Request): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    const { pathname, search } = new URL(request.url)
    const match = matchRoutes(pathname)
    const isHead = request.method === 'HEAD'
    if (!match) return statusDocument(404, isHead)

    request.signal.throwIfAborted()

    let rawInputs: PendingProps
    let inputs: Map<string, ParsedInputs>

    try {
      rawInputs = { params: match.params, search: readSearch(search) }
      const validation = resolveRouteInputs(match.chain, bindings, rawInputs)
      inputs = validation instanceof Promise ? await waitForRequestWork(validation, request.signal) : validation
      request.signal.throwIfAborted()
    } catch (error) {
      request.signal.throwIfAborted()
      if (error instanceof InvalidRouteInput) return statusDocument(400, isHead)

      console.error(error)
      return statusDocument(500, isHead)
    }

    // HEAD still matches the route and validates its inputs. It can return before creating a store or running
    // loaders.
    if (isHead) return new Response(null, { status: 200, headers: htmlHeaders })

    // Initialize the store with the matched destination's pattern.
    const { pattern } = match.chain.at(-1)!
    const store = createStore({ pathname, pattern })
    const initialState = store.getState()

    const { loaderRequest, selectionSignal, lifetime, deliver } = startDocumentRequest(request)

    // Deferred loader fields can still use RTK Query after selections finish, so its state is reset only when the
    // response ends. If the renderer samples the store after the reset, the reset adds nothing to send: Waypoint never
    // delivers removed cache entries or RTK Query bookkeeping.
    lifetime.signal.addEventListener('abort', () => releaseQueries(store), { once: true })

    const loaderArgs = { request: loaderRequest, params: match.params, store }
    const routeModules = prepareRouteModules(match.chain, bindings, inputs, loaderArgs, selectionSignal)
    const document: MatchedDocument = { ...routeModules, initialState, store, rawInputs, selectionSignal }

    try {
      const response = await render(document, lifetime, loaderRequest)
      return deliver(response)
    } catch (error) {
      if (request.signal.aborted) throw error

      lifetime.onError(error)
      return statusDocument(500)
    }
  }
}
