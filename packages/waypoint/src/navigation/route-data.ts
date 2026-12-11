import type { ReactNode } from 'react'

import type { RouteData, RoutePattern } from '../modules/module-types'
import type { RouteRecord } from '../modules/selection-observer'
import type { MatchedRouteIdentity } from '../routing/route-lookup'

import { createContext, createElement, useContext, useMemo, useSyncExternalStore } from 'react'

import { findMatchedRoute, serverOnlyRouteError } from '../routing/route-lookup'

/**
 * A matched route that encloses a component. `record` is what the browser has of the route's data: its validated
 * inputs and loader record from this delivery. A route that renders only on the server keeps its data there.
 */
export type RouteEntry = MatchedRouteIdentity & { record?: RouteRecord | undefined }

/** The data a route's view renders. During a refresh it can be the data the view keeps while the new data loads. */
export type RenderedData = { readonly data: Record<string, unknown>; readonly loaderData: Record<string, unknown> }

/**
 * What a route's view renders, as an external store. A view's data changes with Redux, but the context that has this
 * store stays the same, so a change never reaches content that React hasn't hydrated yet.
 */
export type RouteView = {
  subscribe(listener: () => void): () => void
  getSnapshot(): RenderedData
  getServerSnapshot(): RenderedData
}

type ShownRoute = { route: RouteEntry; view: RouteView }

/** The enclosing routes, from the root. An entry stays the same for its delivery, so selections can depend on it. */
const EnclosingRoutes = createContext<readonly RouteEntry[]>([])

/** The enclosing routes of content whose place in the route tree the renderer doesn't know. */
const unknownRoutes: readonly RouteEntry[] = []

/** Content with an unknown place in the route tree read a route. */
class UnknownRouteAncestry extends Error {}

export function isUnknownRouteAncestry(error: unknown) {
  return error instanceof UnknownRouteAncestry
}

/** The views of the enclosing client routes. */
const ShownRoutes = createContext<readonly ShownRoute[]>([])

/** The routes that enclose a route's view, which its selector reads in the browser. */
export function useEnclosingRoutes() {
  return useContext(EnclosingRoutes)
}

/**
 * Put a route below the routes that enclose it. A client route's view passes what it renders, so the components below
 * read exactly what it shows. A server-only route passes none.
 */
export function RouteDataProvider({
  route,
  view,
  children,
}: {
  route: RouteEntry
  view?: RouteView | undefined
  children: ReactNode
}) {
  const enclosing = useContext(EnclosingRoutes)
  const shownRoutes = useContext(ShownRoutes)

  const routes = useMemo(() => (enclosing === unknownRoutes ? enclosing : [...enclosing, route]), [enclosing, route])
  const shown = useMemo(() => (view ? [...shownRoutes, { route, view }] : shownRoutes), [shownRoutes, route, view])

  return createElement(
    EnclosingRoutes.Provider,
    { value: routes },
    createElement(ShownRoutes.Provider, { value: shown }, children),
  )
}

/**
 * Give content the routes above the route occurrence at `depth` in the matched chain. An inherited ErrorBoundary can
 * show in a descendant's place, and it still reads the routes above the occurrence that declares it.
 */
export function RouteAncestry({ depth, children }: { depth: number; children: ReactNode }) {
  const enclosing = useContext(EnclosingRoutes)
  const routes = useMemo(
    () => (enclosing === unknownRoutes ? enclosing : enclosing.slice(0, depth)),
    [enclosing, depth],
  )

  return createElement(EnclosingRoutes.Provider, { value: routes }, children)
}

/**
 * Render content whose place in the route tree isn't known, like a component that a refresh renders beside the tree to
 * discover the components inside it. Reading a route there throws `UnknownRouteAncestry` instead of guessing.
 */
export function UnknownAncestry({ children }: { children: ReactNode }) {
  return createElement(EnclosingRoutes.Provider, { value: unknownRoutes }, children)
}

/**
 * Read a matched route that encloses this component: its validated `params` and `search`, its selected `data`, and
 * its original `loaderData`. Name the route by its full pattern, as the route tree declares it, and pass its module's
 * type, for example `useRouteData<typeof import('./project')>('/projects/:id')`. A type-only reference is enough.
 *
 * The result is what that route's view renders in this delivery, so it never comes from an earlier page and never
 * suspends. It changes when the route's selection reacts to Redux. A deferred `loaderData` field is the same Promise
 * the route received: React's `use` waits for it at this component's nearest Suspense boundary.
 *
 * A pattern names the route or layout that declares it, never an index that shares it. The hook throws if no
 * enclosing route has the pattern, if routes of different files share it, or if the route renders only on the
 * server. A Server Component reads the routes above it in its route's `select`.
 */
export function useRouteData<Module = never>(pattern: RoutePattern<Module>): RouteData<Module> {
  const enclosing = useContext(EnclosingRoutes)
  if (enclosing === unknownRoutes)
    throw new UnknownRouteAncestry(`Can’t read "${pattern}" where the enclosing routes aren’t known.`)

  const route = findMatchedRoute(enclosing, pattern)
  const shown = useContext(ShownRoutes).find((entry) => entry.route === route)

  if (!route.record) throw serverOnlyRouteError(pattern)
  if (!shown) throw new Error(`The route "${pattern}" hasn’t rendered its view here.`)

  const { params, search } = route.record
  const { view } = shown
  const { data, loaderData } = useSyncExternalStore(view.subscribe, view.getSnapshot, view.getServerSnapshot)
  const result = useMemo(() => ({ params, search, data, loaderData }), [params, search, data, loaderData])

  // The caller names the route's module type. The runtime finds the route by its pattern.
  return result as RouteData<Module>
}
