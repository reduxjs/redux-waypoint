import type { RouteProps } from '@reduxjs/waypoint'
import type { DocumentReader, InputSchemas, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, DocumentState, DocumentStore } from './model'
import type { BoundActions } from './route-actions'

import { createRouteSelection } from '@reduxjs/waypoint/internal/selection'
import { createElement, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react'

import { SelectionFailure } from './selection-boundary'

/** Route view props after module binding. Each file can have a different loader record. */
export type ViewFields = RouteProps<InputSchemas & { loader: () => Record<string, unknown> }>

type SelectedRouteProps = Omit<ViewFields, keyof ParsedInputs> & {
  caller?: Record<string, unknown> | undefined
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

/**
 * Subscribe to this view's selection. A pending dependency suspends the view and a failure goes to the nearest
 * selection boundary.
 */
export function SelectedRoute({
  component,
  caller,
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
      }),
    [file, select, caller, inputs, loaderData, data, snapshot, store, reader],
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
    // Route and caller keys scope this ref to the mounted occurrence. Ordinary navigations
    // get a new page identity even when React preserves this layout.
    const previous = committed.current
    if (previous && previous.page === pageIdentity && previous.reader !== reader && previous.file === file) {
      fields = previous.fields
    } else {
      throw reader.waitFor(outcome.dependencies)
    }
  }

  return createElement(component, { children, ...caller, ...fields, ...(actions && { actions }), ...inputs })
}
