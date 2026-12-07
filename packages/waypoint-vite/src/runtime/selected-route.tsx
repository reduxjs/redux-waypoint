import type { RouteProps } from '@reduxjs/waypoint'
import type { RouteEntry, RouteView } from '@reduxjs/waypoint/internal/navigation'
import type { DocumentReader, InputSchemas, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType, ReactNode } from 'react'

import type { BrowserSelector, DocumentState, DocumentStore } from './model'
import type { BoundActions } from './route-actions'

import { RouteDataProvider, useEnclosingRoutes } from '@reduxjs/waypoint/internal/navigation'
import { createRouteSelection, selectedRouteView } from '@reduxjs/waypoint/internal/selection'
import { createElement, useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'

import { SelectionFailure } from './selection-boundary'

/** Route view props after module binding. Each file can have a different loader record. */
export type ViewFields = RouteProps<InputSchemas & { loader: () => Record<string, unknown> }>

type SelectedRouteProps = Omit<ViewFields, keyof ParsedInputs> & {
  caller?: Record<string, unknown> | undefined
  /** A route's view tells the routes below it what it renders. A managed component's view has no route. */
  route?: RouteEntry | undefined
  actions?: BoundActions | undefined
  inputs: ParsedInputs
  component: ComponentType<ViewFields>
  file: string
  select: BrowserSelector
  store: DocumentStore
  snapshot: DocumentState | undefined
  pageIdentity?: object | undefined
  reader: DocumentReader
  discoveringComponents?: true | undefined
}

/** Let the components below a route's view read the data it renders. A managed component's view has no route. */
export function ShownRoute({
  route,
  view,
  children,
}: {
  route: RouteEntry | undefined
  view: RouteView | undefined
  children: ReactNode
}) {
  if (!route) return children

  return (
    <RouteDataProvider route={route} view={view}>
      {children}
    </RouteDataProvider>
  )
}

/**
 * Subscribe to this view's selection. A pending dependency suspends the view and a failure goes to the nearest
 * selection boundary.
 */
export function SelectedRoute({
  component,
  caller,
  route,
  file,
  select,
  store,
  reader,
  pageIdentity,
  discoveringComponents,
  snapshot,
  data,
  loaderData,
  inputs,
  actions,
  children,
}: SelectedRouteProps) {
  // A route's selector reads the routes above it. They keep their entries for a delivery, as this route does.
  const enclosing = useEnclosingRoutes()
  const routes = route ? enclosing : undefined

  const selection = useMemo(
    () =>
      createRouteSelection({
        file,
        select,
        inputs: caller ? { ...inputs, props: caller } : inputs,
        loaderData,
        data,
        snapshot,
        store,
        reader,
        routes,
      }),
    [file, select, caller, inputs, loaderData, data, snapshot, store, reader, routes],
  )

  const serverSnapshot = discoveringComponents ? selection.getSnapshot : selection.getServerSnapshot
  const outcome = useSyncExternalStore(selection.subscribe, selection.getSnapshot, serverSnapshot)

  // Client Redux state can select a different deferred field than the SSR discovery pass.
  // Keep the projection and raw record together until this delivery can replace them.
  const committed = useRef<{
    page: object
    reader: DocumentReader
    file: string
    fields: Pick<ViewFields, 'data' | 'loaderData'>
  } | null>(null)

  /**
   * The fields this view keeps while a refresh of its page loads. Route and caller keys scope the ref to the mounted
   * occurrence. Ordinary navigations get a new page identity even when React preserves this layout.
   */
  const keptFields = useCallback(() => {
    const previous = committed.current
    if (previous && previous.page === pageIdentity && previous.reader !== reader && previous.file === file) {
      return previous.fields
    }
  }, [pageIdentity, reader, file])

  // The components below read what this view renders without suspending, and follow its selection.
  const view = useMemo(
    () => route && selectedRouteView(selection, loaderData, keptFields, !!discoveringComponents),
    [route, selection, loaderData, keptFields, discoveringComponents],
  )

  useLayoutEffect(() => {
    if (pageIdentity && outcome.status === 'ready') {
      committed.current = { page: pageIdentity, reader, file, fields: { data: outcome.data, loaderData } }
    } else if (outcome.status === 'failed') {
      committed.current = null
    }
  }, [pageIdentity, outcome, reader, file, loaderData])

  if (outcome.status === 'failed') return <SelectionFailure selection={selection} />

  let fields
  if (outcome.status === 'ready') {
    fields = { data: outcome.data, loaderData }
  } else {
    fields = keptFields()
    if (!fields) throw reader.waitFor(outcome.dependencies)
  }

  return (
    <ShownRoute route={route} view={view}>
      {createElement(component, { children, ...caller, ...fields, ...(actions && { actions }), ...inputs })}
    </ShownRoute>
  )
}
