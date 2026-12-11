import type { ReactNode } from 'react'

import type { RequestContext, RequestErrorReporter, RequestMiddleware } from '../../src'
import type { RouteNode } from '../../src/routing/route-tree'
import type { DocumentStore, ModuleTable } from '../../src/server/module-binding'
import type { PresentationScope } from '../../src/server/module-runtime'
import type { RenderDocument } from '../../src/server/request'
import type { DefaultStore, RouteState } from '../../src/store'
import type { DocumentModules } from './document-modules'

import { createElement } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { Provider } from 'react-redux'

import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'
import { renderRouteModules } from './module-boundaries'

type StoreFactory<AppStore> = (route: RouteState, snapshot?: undefined, context?: RequestContext) => AppStore
type DocumentHandler = (request: Request) => Promise<Response>

/** The runtime owns the outer document. Route modules supply its body through ordinary React composition. */
function documentElement(content: ReactNode) {
  return createElement(
    'html',
    null,
    createElement('head', null, createElement('meta', { charSet: 'utf-8' })),
    createElement('body', null, content),
  )
}

/**
 * Bind a normalized tree to its statically imported modules. Compile the matcher once per
 * application, then use the request URL's pathname for every document request.
 */
export function createDocumentHandler<
  Results extends Record<string, unknown>,
  Selectors extends Record<string, unknown>,
  Params,
  Search,
>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, Selectors, DefaultStore, Params, Search>,
): DocumentHandler
export function createDocumentHandler<
  Results extends Record<string, unknown>,
  Selectors extends Record<string, unknown>,
  Params,
  Search,
  AppStore extends DocumentStore,
>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, Selectors, NoInfer<AppStore>, Params, Search>,
  createStore: StoreFactory<AppStore>,
  applicationMiddleware?: readonly RequestMiddleware[],
  scope?: PresentationScope,
  reportError?: RequestErrorReporter,
): DocumentHandler
export function createDocumentHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  createStore: StoreFactory<DocumentStore> = createDefaultStore,
  applicationMiddleware: readonly RequestMiddleware[] = [],
  scope: PresentationScope = 'region',
  reportError?: RequestErrorReporter,
): DocumentHandler {
  const render: RenderDocument = async (document, lifetime) => {
    const { routes, store, waitForChange } = document
    const content = renderRouteModules(routes, store, waitForChange, scope)
    const root = documentElement(createElement(Provider, { store, children: content }))
    const stream = await Promise.race([
      renderToReadableStream(root, { signal: lifetime.signal, onError: lifetime.onError }),
      document.rootFailure,
    ])

    if (!stream) return null
    void stream.allReady.then(lifetime.finishSelections, lifetime.finishSelections)

    return new Response(stream, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }

  return createRequestHandler(
    routes,
    modules,
    createStore,
    render,
    applicationMiddleware,
    undefined,
    undefined,
    reportError,
  )
}
