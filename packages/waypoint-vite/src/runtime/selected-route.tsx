import type { RouteProps } from '@reduxjs/waypoint'
import type { DocumentReader, InputSchemas, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, DocumentState, DocumentStore } from './model'

import { createRouteSelection } from '@reduxjs/waypoint/internal/selection'
import { createElement, useMemo, useSyncExternalStore } from 'react'

import { SelectionFailure } from './selection-boundary'

/** The props a route view receives, with its loader data as a plain record. */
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
}

/** Renders a view with its selector's live data, suspending while pending and reporting failures. */
export function SelectedRoute({
  component,
  caller,
  file,
  select,
  store,
  reader,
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

  const outcome = useSyncExternalStore(selection.subscribe, selection.getSnapshot, selection.getServerSnapshot)

  if (outcome.status === 'pending') throw reader.waitFor(outcome.dependencies)
  if (outcome.status === 'failed') return <SelectionFailure selection={selection} />

  return createElement(component, { children, ...caller, data: outcome.data, loaderData, ...inputs })
}
