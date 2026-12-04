import type { RouteProps } from '@reduxjs/waypoint'
import type { DocumentReader, InputSchemas, ParsedInputs } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, DocumentState, DocumentStore } from './model'

import { createRouteSelection } from '@reduxjs/waypoint/internal/selection'
import { createElement, useMemo, useSyncExternalStore } from 'react'

import { SelectionFailure } from './selection-boundary'

export type ViewFields = RouteProps<InputSchemas & { loader: () => Record<string, unknown> }>

type SelectedProps = Omit<ViewFields, keyof ParsedInputs> & {
  caller?: Record<string, unknown> | undefined
  inputs: ParsedInputs
  component: ComponentType<ViewFields>
  file: string
  select: BrowserSelector
  store: DocumentStore
  snapshot: DocumentState | undefined
  reader: DocumentReader
}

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
}: SelectedProps) {
  const source = useMemo(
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

  const current = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getServerSnapshot)

  if (current.status === 'pending') throw reader.waitFor(current.dependencies)
  if (current.status === 'failed') return <SelectionFailure source={source} />

  return createElement(component, { children, ...caller, data: current.data, loaderData, ...inputs })
}
