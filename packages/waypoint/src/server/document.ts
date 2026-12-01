import type { ReactNode } from 'react'

import type { RouteNode } from '../routing/route-tree'
import type { DefaultStore, RouteState } from '../store'
import type { DocumentModules, DocumentStore, ModuleTable } from './module-binding'

import { createElement } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { Provider } from 'react-redux'

import { createDefaultStore } from '../store'
import { renderRouteModules } from './module-boundaries'
import { createRequestHandler } from './request'

type StoreFactory<AppStore> = (route: RouteState) => AppStore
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
>(routes: readonly RouteNode[], modules: DocumentModules<Results, Selectors, DefaultStore>): DocumentHandler
export function createDocumentHandler<
  Results extends Record<string, unknown>,
  Selectors extends Record<string, unknown>,
  AppStore extends DocumentStore,
>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, Selectors, NoInfer<AppStore>>,
  createStore: StoreFactory<AppStore>,
): DocumentHandler
export function createDocumentHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  createStore: StoreFactory<DocumentStore> = createDefaultStore,
): DocumentHandler {
  return createRequestHandler(routes, modules, createStore, async (document, lifetime) => {
    const { routes, params, store, waitForChange } = document
    const content = renderRouteModules(routes, params, store, waitForChange)
    const root = documentElement(createElement(Provider, { store, children: content }))
    const stream = await renderToReadableStream(root, { signal: lifetime.signal, onError: lifetime.onError })
    void stream.allReady.then(lifetime.finish, lifetime.finish)
    return stream
  })
}
