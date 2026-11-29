import { createElement } from 'react'

import type { ComponentType, ReactNode } from 'react'

import { renderToStaticMarkup } from 'react-dom/server'

import { createRouteMatcher } from '../match-routes'

import type { RouteNode } from '../route-tree'

type DocumentModule = {
  default: ComponentType<{ params: Readonly<Record<string, string>>; children: ReactNode }>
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
export function createDocumentHandler(routes: readonly RouteNode[], modules: Readonly<Record<string, DocumentModule>>) {
  const matchRoutes = createRouteMatcher(routes)

  return (request: Request): Response => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
    }

    const match = matchRoutes(new URL(request.url).pathname)
    const options = { status: match ? 200 : 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    if (request.method === 'HEAD') return new Response(null, options)
    if (!match) return new Response(renderDocument(createElement('h1', null, 'Not Found')), options)

    // The destination starts with no child. Each parent receives the already composed inner tree.
    const content = match.chain.reduceRight<ReactNode>((children, node) => {
      const component = Object.hasOwn(modules, node.file) && modules[node.file]?.default
      if (!component) throw new Error(`Missing default component for route module "${node.file}".`)

      return createElement(component, { params: match.params, children })
    }, null)

    return new Response(renderDocument(content), options)
  }
}
