import type { ParsedInputs, PendingProps } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { DocumentState, DocumentStore, ModuleTable } from './module-binding'
import type { RoutePresentation } from './module-runtime'

import { createRouteMatcher } from '../routing/match-routes'
import { bindModules } from './module-binding'
import { prepareRouteModules } from './module-runtime'
import { waitForRequestWork } from './request-work'
import { InvalidRouteInput, readSearch, resolveRouteInputs } from './route-inputs'

const htmlHeaders = { 'Content-Type': 'text/html; charset=utf-8' }
const statusMessages = { 400: 'Bad Request', 404: 'Not Found', 500: 'Internal Server Error' }

type ErrorStatus = keyof typeof statusMessages

/** Everything a renderer needs to present one matched document request. */
export interface MatchedDocument {
  rawInputs: PendingProps
  /** Ends when the renderer calls finishSelections, or when the response ends. */
  selectionSignal: AbortSignal
  /** An unowned failure can still choose the HTTP status before the HTML shell is sent. */
  rootFailure: Promise<null>
  initialState: DocumentState
  routes: RoutePresentation[]
  store: DocumentStore
  /** Resolves when a suspended route should check its selection again. */
  waitForChange(): Promise<void>
}

export interface RenderLifetime {
  /** Ends when the request disconnects, rendering fails or the response body ends. */
  signal: AbortSignal
  /** Log a rendering failure and end the response, unless it has already ended. */
  onError(error: unknown): void
  /** End the selection scope while the response stays live. */
  finishSelections(): void
}

export type RenderDocument = (
  document: MatchedDocument,
  lifetime: RenderLifetime,
  request: Request,
) => Promise<Response | null>

/** A minimal HTML error page for the status, or an empty body for HEAD requests. */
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

  /** Release the body reader and end the response's loader work. */
  function endResponseWork(reason?: unknown) {
    reader.releaseLock()
    responseWork.abort(reason)
  }

  return new ReadableStream<Uint8Array>({
    /** Forward the next rendered chunk, ending loader work once the body ends or fails. */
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

    /** Cancel the rendered body and end loader work when the client cancels. */
    cancel(reason) {
      const canceled = reader.cancel(reason)
      endResponseWork(reason)

      return canceled
    },
  })
}

/**
 * Create the request's two cancellation scopes. Loaders can produce bytes after React has finished
 * selecting views, so ending selection leaves the response live. Ending the response or
 * disconnecting ends both scopes.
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
    /** Log a rendering failure and end the response, unless it has already ended. */
    onError(error) {
      if (responseSignal.aborted) return

      console.error(error)
      responseWork.abort(new Error('Document rendering failed.'))
    },
  }

  /** Keep loader work alive through the rendered body, or return a 500 page for a null or failed render. */
  function deliver(response: Response | null) {
    if (responseSignal.aborted) {
      // Rendering can return a body after the caller disconnects or React reports a fatal error.
      void response?.body?.cancel(responseSignal.reason).catch(() => {})
      incoming.signal.throwIfAborted()
      return statusDocument(500)
    }

    // Nothing streams after a bodyless response, so its loader work ends now.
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

    // A HEAD request ends once its inputs are valid, without a store, loaders or rendering.
    if (isHead) return new Response(null, { status: 200, headers: htmlHeaders })

    // The winning destination is the last node of the matched chain.
    const { pattern } = match.chain.at(-1)!
    const store = createStore({ pathname, pattern })
    const initialState = store.getState()

    const { loaderRequest, selectionSignal, lifetime, deliver } = startDocumentRequest(request)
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
