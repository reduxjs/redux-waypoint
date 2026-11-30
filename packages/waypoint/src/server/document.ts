import type { Store } from '@reduxjs/toolkit'
import type { ComponentType, ReactNode } from 'react'

import type { LoaderArgs, RouteProps } from '../module-types'
import type { RouteNode } from '../route-tree'
import type { DefaultStore, RouteState } from '../store'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Provider } from 'react-redux'

import { createRouteMatcher } from '../match-routes'
import { createDefaultStore } from '../store'
import { loadModuleData } from './load-module'

type RenderProps = RouteProps<{ loader: () => Record<string, unknown> }>

/** Infer each module's props from its own loader. An untyped binding can only assume unknown field values. */
type DocumentModule<Result, AppStore> = {
  loader?: (args: LoaderArgs<unknown, AppStore>) => Result
  default: ComponentType<unknown extends Result ? RenderProps : RouteProps<{ loader: () => Result }>>
}

type DocumentModules<Results, AppStore> = { readonly [File in keyof Results]: DocumentModule<Results[File], AppStore> }

type DocumentStore = Store<{ waypoint: RouteState }>
type StoreFactory<AppStore> = (route: RouteState) => AppStore
type DocumentHandler = (request: Request) => Promise<Response>

/** Resolve all filenames before any request can start a loader. */
function bindModules<Results extends Record<string, unknown>>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, never>,
) {
  const bindings = new Map<string, DocumentModule<unknown, DocumentStore>>()
  for (const { file } of routes) {
    if (bindings.has(file)) continue
    const module = Object.hasOwn(modules, file) ? modules[file] : undefined
    if (!module?.default) throw new Error(`Missing default component for route module "${file}".`)
    // Filename lookup erases the individual result type. Keep the component and loader
    // together so only this module's validated fields are passed back to its component.
    bindings.set(file, module as DocumentModule<unknown, DocumentStore>)
  }
  return bindings
}

/** The runtime owns the outer document. Route modules supply its body through ordinary React composition. */
function renderDocument(content: ReactNode): string {
  const document = createElement(
    'html',
    null,
    createElement('head', null, createElement('meta', { charSet: 'utf-8' })),
    createElement('body', null, content),
  )

  return '<!DOCTYPE html>' + renderToStaticMarkup(document)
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
    const options = { status: match ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }

    // HEAD matches for status and headers only, without executing loaders or rendering components.
    if (request.method === 'HEAD') return new Response(null, options)
    if (!match) return new Response(renderDocument(createElement('h1', null, 'Not Found')), options)

    const store = createStore({ pathname, pattern: match.chain.at(-1)!.pattern })
    const args = { request, params: match.params, store }
    const files = new Set(match.chain.map((node) => node.file))
    const entries = await Promise.all(
      [...files].map(async (file) => {
        const module = bindings.get(file)!
        const fields = await loadModuleData(file, module.loader, args)
        return [file, { component: module.default, fields }] as const
      }),
    )
    const loaded = new Map(entries)

    const content = match.chain.reduceRight<ReactNode>((children, { file }) => {
      const { component, fields } = loaded.get(file)!
      return createElement(component, { ...fields, params: match.params, children })
    }, null)

    return new Response(renderDocument(createElement(Provider, { store, children: content })), options)
  }
}
