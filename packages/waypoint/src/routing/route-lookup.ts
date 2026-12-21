import type { RouteNode } from './route-tree'

/** The part of a manifest node that travels with a route's view through Flight. */
export type RoutePlace = Pick<RouteNode, 'kind' | 'pattern' | 'routeId'>

/** What a lookup needs to know about a matched route on the server or in the browser. */
export type MatchedRouteIdentity = RoutePlace & Pick<RouteNode, 'file'>

function describe(routes: readonly MatchedRouteIdentity[]) {
  return routes.map(({ pattern, file }) => `"${pattern}" (${file})`).join(', ') || 'none'
}

/**
 * An ID names the module's outermost enclosing mount, even when pathless layouts share a pattern.
 * A slash-prefixed pattern is ambiguous if it matches different files. Repeated occurrences of one
 * file share data, so the outermost one answers. Neither lookup can target an index.
 */
export function findMatchedRoute<Route extends MatchedRouteIdentity>(routes: readonly Route[], lookup: string): Route {
  if (!lookup.startsWith('/')) {
    const target = routes.find((route) => route.kind !== 'index' && route.routeId === lookup)
    if (target) return target

    if (routes.some((route) => route.kind === 'index' && route.routeId === lookup)) {
      throw new Error(`The index route "${lookup}" receives its own data as props and cannot be a lookup target.`)
    }

    const names = routes.flatMap(({ kind, routeId }) => (kind !== 'index' && routeId ? [`"${routeId}"`] : []))
    throw new Error(
      `No enclosing route has routeId "${lookup}". Enclosing route IDs: ${names.join(', ') || 'none'}. ` +
        'Check the routeId export on the enclosing route module.',
    )
  }

  const pattern = lookup
  const candidates = routes.filter((route) => route.kind !== 'index' && route.pattern === pattern)
  const [target] = candidates

  if (!target) {
    const enclosing = routes.filter((route) => route.kind !== 'index')
    const indexHint = routes.some((route) => route.kind === 'index' && route.pattern === pattern)
      ? ' An index route shares its parent’s pattern, and a lookup never names one: an index receives its own data ' +
        'as props.'
      : ''

    throw new Error(
      `No enclosing route has the pattern "${pattern}". Enclosing routes: ${describe(enclosing)}.${indexHint}`,
    )
  }

  if (candidates.some((route) => route.file !== target.file)) {
    throw new Error(
      `The pattern "${pattern}" names more than one enclosing route: ${describe(candidates)}. Read a pathless ` +
        'layout’s data through its own props, or give it a path of its own.',
    )
  }

  return target
}

/**
 * The routes above the first occurrence of `file`. A file that occurs more than once in the chain has one selection,
 * so its selector sees the routes above its outermost occurrence wherever it runs.
 */
export function routesAbove<Route extends MatchedRouteIdentity>(routes: readonly Route[], file: string) {
  const first = routes.findIndex((route) => route.file === file)
  return first === -1 ? routes : routes.slice(0, first)
}

/** A route that renders only on the server keeps its data there. */
export function serverOnlyRouteError(lookup: string) {
  return new Error(
    `The route "${lookup}" renders only on the server, so code that runs in the browser can’t read its data. Read ` +
      'it in the select of a server-only route, or pass what the browser needs down as props.',
  )
}
