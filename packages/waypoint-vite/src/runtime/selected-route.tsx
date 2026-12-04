import type { RouteProps } from '@reduxjs/waypoint'
import type { DocumentReader, InputSchemas, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, DocumentState, DocumentStore } from './model'

import { createRouteSelection } from '@reduxjs/waypoint/internal/selection'
import { createElement, useMemo, useSyncExternalStore } from 'react'
import { Provider } from 'react-redux'

import { SelectionFailure } from './selection-boundary'

/** Route view props after module binding. Each file can have a different loader record. */
export type ViewFields = RouteProps<InputSchemas & { loader: () => Record<string, unknown> }>

type SelectedRouteProps = Omit<ViewFields, keyof ParsedInputs> & {
  caller?: Record<string, unknown> | undefined
  inputs: ParsedInputs
  component: ComponentType<ViewFields>
  file: string
  select: BrowserSelector
  store: DocumentStore
  snapshot: DocumentState | undefined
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
  discoveringComponents,
  snapshot,
  data,
  loaderData,
  inputs,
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

  if (outcome.status === 'pending') throw reader.waitFor(outcome.dependencies)
  if (outcome.status === 'failed') return <SelectionFailure selection={selection} />

  const view = createElement(component, { children, ...caller, data: outcome.data, loaderData, ...inputs })

  // A native use() can retry this component after another dispatch. Its hooks should read the
  // same snapshot as the selected props on that retry.
  return discoveringComponents ? (
    <Provider store={store} serverState={store.getState()}>
      {view}
    </Provider>
  ) : (
    view
  )
}
