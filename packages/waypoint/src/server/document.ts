import type { Store } from '@reduxjs/toolkit'
import type { ReactNode } from 'react'

import type { RouteNode } from '../route-tree'
import type { DefaultStore, RouteState } from '../store'
import type { BoundaryModule } from './module-boundaries'

import { createElement } from 'react'
import { renderToReadableStream, renderToStaticMarkup } from 'react-dom/server'
import { Provider } from 'react-redux'

import { createRouteMatcher } from '../match-routes'
import { createDefaultStore } from '../store'
import { createModulePresentation } from './module-boundaries'

type DocumentModules<Results, AppStore> = { readonly [File in keyof Results]: BoundaryModule<AppStore, Results[File]> }

type DocumentStore = Store<{ waypoint: RouteState }>
type StoreFactory<AppStore> = (route: RouteState) => AppStore
type DocumentHandler = (request: Request) => Promise<Response>

const htmlHeaders = { 'Content-Type': 'text/html; charset=utf-8' }

/** Resolve all filenames before any request can start a loader. */
function bindModules<Results extends Record<string, unknown>>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, never>,
) {
  const bindings = new Map<string, BoundaryModule<DocumentStore>>()
  for (const { file } of routes) {
    if (bindings.has(file)) continue
    const module = Object.hasOwn(modules, file) ? modules[file] : undefined
    if (!module?.default) throw new Error(`Missing default component for route module "${file}".`)
    // Filename lookup erases the individual result type. Keep the component and loader
    // together so only this module's validated fields are passed back to its component.
    bindings.set(file, module as BoundaryModule<DocumentStore>)
  }
  return bindings
}

/** The runtime owns the outer document. Route modules supply its body through ordinary React composition. */
function documentElement(content: ReactNode) {
  return createElement(
    'html',
    null,
    createElement('head', null, createElement('meta', { charSet: 'utf-8' })),
    createElement('body', null, content),
  )
}

/** Static status pages also work when rendering the application's shell has failed. */
function statusDocument(status: number, message: string): Response {
  return new Response('<!DOCTYPE html>' + renderToStaticMarkup(documentElement(createElement('h1', null, message))), {
    status,
    headers: htmlHeaders,
  })
}

/** Stream the React shell as soon as it is ready. Only failures before that point can change HTTP status. */
async function streamDocument(content: ReactNode, rootFailure: Promise<null>, requestSignal: AbortSignal) {
  const controller = new AbortController()
  const signal = AbortSignal.any([requestSignal, controller.signal])
  const shell = renderToReadableStream(documentElement(content), {
    signal,
    onError(error) {
      if (signal.aborted) return
      console.error(error)
      // A render exception is outside the managed loader contract. React can serialize
      // development diagnostics for a Suspense bailout; stop delivery before those bytes.
      controller.abort(new Error('Document rendering failed.'))
    },
  }).then((stream) => {
    // A disconnect can abort the remaining Suspense work after the Response has been returned.
    void stream.allReady.catch(() => {})
    return stream
  })

  try {
    const stream = await Promise.race([shell, rootFailure])
    requestSignal.throwIfAborted()
    if (stream && !controller.signal.aborted) {
      const body = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal })
      return new Response(body, { headers: htmlHeaders })
    }
    controller.abort()
  } catch (error) {
    if (requestSignal.aborted) throw error
    // React reported a shell rendering exception. Keep its message and stack out of the response.
  }
  return statusDocument(500, 'Internal Server Error')
}

/**
 * Bind a normalized tree to its statically imported modules. Compile the matcher once per
 * application, then use the request URL's pathname for every document request.
 */
export function createDocumentHandler<Results extends Record<string, unknown>>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, DefaultStore>,
): DocumentHandler
export function createDocumentHandler<Results extends Record<string, unknown>, AppStore extends DocumentStore>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, NoInfer<AppStore>>,
  createStore: StoreFactory<AppStore>,
): DocumentHandler
export function createDocumentHandler<Results extends Record<string, unknown>>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, never>,
  createStore: StoreFactory<DocumentStore> = createDefaultStore,
): DocumentHandler {
  const matchRoutes = createRouteMatcher(routes)
  const bindings = bindModules(routes, modules)

  return async (request: Request): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    const { pathname } = new URL(request.url)
    const match = matchRoutes(pathname)
    const options = { status: match ? 200 : 404, headers: htmlHeaders }

    // HEAD matches for status and headers only, without executing loaders or rendering components.
    if (request.method === 'HEAD') return new Response(null, options)
    if (!match) return statusDocument(404, 'Not Found')

    request.signal.throwIfAborted()
    const store = createStore({ pathname, pattern: match.chain.at(-1)!.pattern })
    const { content, rootFailure } = createModulePresentation(match.chain, bindings, {
      request,
      params: match.params,
      store,
    })
    return streamDocument(createElement(Provider, { store, children: content }), rootFailure, request.signal)
  }
}
