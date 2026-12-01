import type { LoaderArgs, SelectArgs } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'
import type { ReactReduxContextValue } from 'react-redux'

export type DocumentState = ReturnType<LoaderArgs<unknown>['store']['getState']>
export type DocumentStore = ReactReduxContextValue<DocumentState>['store']

export type BrowserSelector = (
  state: DocumentState,
  context: SelectArgs<{ loader: () => Record<string, unknown> }>,
) => unknown
export type ClientViews = ReadonlyMap<string, { select?: BrowserSelector }>

export type StoreFactory = (route: DocumentState['waypoint'], snapshot?: DocumentState) => DocumentStore
export type FlightDocument = {
  root: ReactNode
  snapshot: Promise<DocumentState>
  updates: AsyncIterable<Record<string, unknown>>
}
export type FlightRecord = { entries: (readonly [PropertyKey, unknown])[]; nullPrototype: boolean }
export type Slot = 'view' | 'pending'

/** SSR reports which Flight slots React reached. These callbacks stay on the server. */
export interface ServerPresentation {
  reach(id: number, slot: Slot): void
  delivered(id: number, slot: Slot): void
  finish(): void
}
