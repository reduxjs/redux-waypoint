import type { LoaderArgs } from '@reduxjs/waypoint'
import type { ModuleSelector } from '@reduxjs/waypoint/internal/selection'
import type { ReactNode } from 'react'
import type { ReactReduxContextValue } from 'react-redux'

export type DocumentState = ReturnType<LoaderArgs<unknown>['store']['getState']>
export type DocumentStore = ReactReduxContextValue<DocumentState>['store']

export type BrowserSelector = ModuleSelector<DocumentState>
export type ClientViews = ReadonlyMap<string, { select?: BrowserSelector }>

export type StoreFactory = (route: DocumentState['waypoint'], snapshot?: DocumentState) => DocumentStore
export type FlightDocument = {
  root: ReactNode
  snapshot: Promise<DocumentState>
  updates: AsyncIterable<Record<string, unknown>>
}
export const flightType = 'text/x-component'
export type FlightDestination = {
  root: ReactNode
  route: DocumentState['waypoint']
  changes: Record<string, unknown>
  /** Flight resolves the shell's client references before releasing the destination model. */
  modules: readonly unknown[]
}
/** Content completion bounds the server store subscription. Both streams travel in one Flight response. */
export type FlightNavigation = {
  content: ReadableStream<Uint8Array>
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
