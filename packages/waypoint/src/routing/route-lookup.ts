import type { RouteNode } from './route-tree'

/** What a lookup needs to know about a matched route. The server and the browser describe routes the same way. */
export type MatchedRouteIdentity = Pick<RouteNode, 'kind' | 'pattern' | 'file'>

function describe(routes: readonly MatchedRouteIdentity[]) {
  return routes.map(({ pattern, file }) => `"${pattern}" (${file})`).join(', ') || 'none'
}

/**
 * Find the matched route that `pattern` names among `routes`, ordered from the root. A pattern names the route or
 * layout that declares it. An index shares its parent's pattern but never has routes below it, so it is never a
 * target. A pathless layout also shares its parent's pattern, so when routes of different files share a pattern the
 * lookup is ambiguous and throws instead of choosing one. Occurrences of one file share the same data, so the
 * outermost one is the target.
 */
export function findMatchedRoute<Route extends MatchedRouteIdentity>(routes: readonly Route[], pattern: string): Route {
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
export function serverOnlyRouteError(pattern: string) {
  return new Error(
    `The route "${pattern}" renders only on the server, so code that runs in the browser can’t read its data. Read ` +
      'it in the select of a server-only route, or pass what the browser needs down as props.',
  )
}
