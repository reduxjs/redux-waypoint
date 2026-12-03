import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { DocumentState, DocumentStore, ModuleTable } from './module-binding'
import type { RoutePresentation } from './module-runtime'

import { createRouteMatcher } from '../routing/match-routes'
import { bindModules } from './module-binding'
import { prepareRouteModules } from './module-runtime'

const headers = { 'Content-Type': 'text/html; charset=utf-8' }

export interface MatchedDocument {
  /** An unowned failure can still choose the HTTP status before the HTML shell is sent. */
  rootFailure: Promise<null>
  initialState: DocumentState
  routes: RoutePresentation[]
  params: Readonly<Record<string, string | undefined>>
  store: DocumentStore
  waitForChange(): Promise<void>
}

export interface RenderLifetime {
  signal: AbortSignal
  onError(error: unknown): void
  finish(): void
}

export type RenderDocument = (
  document: MatchedDocument,
  lifetime: RenderLifetime,
  request: Request,
) => Promise<Response | null>

function statusDocument(status: number, message: 'Not Found' | 'Internal Server Error') {
  const body = `<!DOCTYPE html><html><head><meta charSet="utf-8"/></head><body><h1>${message}</h1></body></html>`
  return new Response(body, { status, headers })
}

/** A consumer can cancel the Fetch response directly, independently of the incoming request signal. */
function documentBody(stream: ReadableStream<Uint8Array>, signal: AbortSignal, abort: (reason: unknown) => void) {
  const reader = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal }).getReader()

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const chunk = await reader.read()
      if (chunk.done) controller.close()
      else controller.enqueue(chunk.value)
    },
    cancel(reason) {
      const canceled = reader.cancel(reason)
      abort(reason)
      return canceled
    },
  })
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

    const { pathname } = new URL(request.url)
    const match = matchRoutes(pathname)

    if (request.method === 'HEAD') return new Response(null, { status: match ? 200 : 404, headers })
    if (!match) return statusDocument(404, 'Not Found')

    request.signal.throwIfAborted()
    const store = createStore({ pathname, pattern: match.chain.at(-1)!.pattern })
    const initialState = store.getState()
    const rendering = new AbortController()
    const selections = new AbortController()
    const signal = AbortSignal.any([request.signal, rendering.signal])
    // Adapters can wrap a native Request. Cloning this bodyless GET gives the
    // constructor a Fetch request to which it can attach the document's signal.
    const loaderRequest = new Request(request.clone(), {
      signal,
      referrer: request.referrer,
      referrerPolicy: request.referrerPolicy,
    })

    const {
      routes: presentations,
      waitForChange,
      rootFailure,
    } = prepareRouteModules(
      match.chain,
      bindings,
      { request: loaderRequest, params: match.params, store },
      AbortSignal.any([signal, selections.signal]),
    )

    const document = { rootFailure, initialState, routes: presentations, waitForChange, params: match.params, store }
    const lifetime = {
      signal,
      finish: () => selections.abort(),
      onError(error: unknown) {
        if (signal.aborted) return
        console.error(error)
        // Stop React before a development diagnostic for an unexpected render failure reaches the response.
        rendering.abort(new Error('Document rendering failed.'))
      },
    }

    try {
      const response = await render(document, lifetime, loaderRequest)

      request.signal.throwIfAborted()

      if (response && !signal.aborted) {
        if (!response.body) {
          rendering.abort()
          return response
        }

        const body = documentBody(response.body, signal, (reason) => rendering.abort(reason))
        return new Response(body, response)
      }
    } catch (error) {
      if (request.signal.aborted) throw error
      lifetime.onError(error)
    }

    rendering.abort()
    selections.abort()
    return statusDocument(500, 'Internal Server Error')
  }
}
