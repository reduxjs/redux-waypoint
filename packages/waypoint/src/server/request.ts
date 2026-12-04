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

const headers = { 'Content-Type': 'text/html; charset=utf-8' }

export interface MatchedDocument {
  rawInputs: PendingProps
  selectionSignal: AbortSignal
  /** An unowned failure can still choose the HTTP status before the HTML shell is sent. */
  rootFailure: Promise<null>
  initialState: DocumentState
  routes: RoutePresentation[]
  store: DocumentStore
  waitForChange(): Promise<void>
}

export interface RenderLifetime {
  signal: AbortSignal
  onError(error: unknown): void
  finishSelections(): void
}

export type RenderDocument = (
  document: MatchedDocument,
  lifetime: RenderLifetime,
  request: Request,
) => Promise<Response | null>

function statusDocument(status: 400 | 404 | 500, head = false) {
  if (head) return new Response(null, { status, headers })
  const message = { 400: 'Bad Request', 404: 'Not Found', 500: 'Internal Server Error' }[status]
  const body = `<!DOCTYPE html><html><head><meta charSet="utf-8"/></head><body><h1>${message}</h1></body></html>`
  return new Response(body, { status, headers })
}

/** The outgoing body owns loader work through its last byte, including deferred Flight data
 * sent after the HTML renderer is ready. End that work on EOF, stream failure or cancellation.
 */
function responseBody(stream: ReadableStream<Uint8Array>, signal: AbortSignal, responseWork: AbortController) {
  const reader = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal }).getReader()

  function finish(reason?: unknown) {
    reader.releaseLock()
    responseWork.abort(reason)
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const chunk = await reader.read()
        if (!chunk.done) {
          controller.enqueue(chunk.value)
          return
        }

        controller.close()
        finish()
      } catch (error) {
        controller.error(error)
        finish(error)
      }
    },

    cancel(reason) {
      const canceled = reader.cancel(reason)
      finish(reason)
      return canceled
    },
  })
}

/** Loaders can produce bytes after React has finished selecting views. Ending selection
 * leaves the response live. Ending the response or disconnecting ends both scopes.
 */
function startDocumentRequest(incoming: Request) {
  const responseWork = new AbortController()
  const selectionWork = new AbortController()
  const signal = AbortSignal.any([incoming.signal, responseWork.signal])
  const selectionSignal = AbortSignal.any([signal, selectionWork.signal])

  // A hosting adapter may wrap the incoming Request. Clone the bodyless GET before attaching the loader signal.
  const loaderRequest = new Request(incoming.clone(), {
    signal,
    referrer: incoming.referrer,
    referrerPolicy: incoming.referrerPolicy,
  })

  const rendering: RenderLifetime = {
    signal,
    finishSelections: () => selectionWork.abort(),
    onError(error) {
      if (signal.aborted) return
      console.error(error)
      responseWork.abort(new Error('Document rendering failed.'))
    },
  }

  function deliver(response: Response | null) {
    if (signal.aborted) {
      // Rendering can return a body after the caller disconnects or React reports a fatal error.
      void response?.body?.cancel(signal.reason).catch(() => {})
      incoming.signal.throwIfAborted()
      return statusDocument(500)
    }

    if (!response?.body) {
      responseWork.abort()
      return response ?? statusDocument(500)
    }

    return new Response(responseBody(response.body, signal, responseWork), response)
  }

  return { loaderRequest, selectionSignal, rendering, deliver }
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
    const head = request.method === 'HEAD'
    if (!match) return statusDocument(404, head)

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
      if (error instanceof InvalidRouteInput) return statusDocument(400, head)
      console.error(error)
      return statusDocument(500, head)
    }
    if (head) return new Response(null, { status: 200, headers })

    const store = createStore({ pathname, pattern: match.chain.at(-1)!.pattern })
    const initialState = store.getState()

    const { loaderRequest, selectionSignal, rendering, deliver } = startDocumentRequest(request)
    const args = { request: loaderRequest, params: match.params, store }
    const presentations = prepareRouteModules(match.chain, bindings, inputs, args, selectionSignal)
    const document = { ...presentations, initialState, store, rawInputs, selectionSignal }

    try {
      const response = await render(document, rendering, loaderRequest)
      return deliver(response)
    } catch (error) {
      if (request.signal.aborted) throw error
      rendering.onError(error)
      return statusDocument(500)
    }
  }
}
