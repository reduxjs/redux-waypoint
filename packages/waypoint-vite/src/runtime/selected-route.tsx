import type { RouteProps } from '@reduxjs/waypoint'
import type { DocumentReader } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, DocumentState, DocumentStore } from './model'

import { createRouteSelection } from '@reduxjs/waypoint/internal/selection'
import { createElement, useMemo, useSyncExternalStore } from 'react'

import { SelectionFailure } from './selection-boundary'

export type ViewFields = RouteProps<{ loader: () => Record<string, unknown> }>

type SelectedProps = ViewFields & {
  component: ComponentType<ViewFields>
  file: string
  select: BrowserSelector
  store: DocumentStore
  snapshot: DocumentState | undefined
  reader: DocumentReader
}

export function SelectedRoute({
  component,
  file,
  select,
  store,
  reader,
  snapshot,
  data,
  loaderData,
  params,
  children,
}: SelectedProps) {
  const source = useMemo(
    () => createRouteSelection({ file, select, params, loaderData, data, snapshot, store, reader }),
    [file, select, params, loaderData, data, snapshot, store, reader],
  )
  const current = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getServerSnapshot)

  if (current.status === 'pending') throw reader.waitFor(current.dependencies)
  if (current.status === 'failed') return <SelectionFailure source={source} />

  return createElement(component, { data: current.data, loaderData, params, children })
}
