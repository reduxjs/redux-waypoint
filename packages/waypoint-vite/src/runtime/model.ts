import type { LoaderArgs } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'
import type { ReactReduxContextValue } from 'react-redux'

export type DocumentState = ReturnType<LoaderArgs<unknown>['store']['getState']>
export type DocumentStore = ReactReduxContextValue<DocumentState>['store']

export type StoreFactory = (route: DocumentState['waypoint'], snapshot?: DocumentState) => DocumentStore
export type FlightDocument = { root: ReactNode; snapshot: Promise<DocumentState> }
export type FlightRecord = { entries: (readonly [PropertyKey, unknown])[]; nullPrototype: boolean }
export type Slot = 'view' | 'pending'

/** Request-local notifications between the two server renderers. Only slot results cross Flight. */
export interface ServerPresentation {
  reach(id: number, slot: Slot): void
  delivered(id: number, slot: Slot): void
  finish(): void
}
