'use client'

import type { ErrorProps, PendingProps, RouteProps } from '@reduxjs/waypoint'
import type { ComponentType, ReactNode } from 'react'

import type {
  BrowserSelector,
  DocumentState,
  DocumentStore,
  FlightDocument,
  FlightRecord,
  ServerPresentation,
  Slot,
  StoreFactory,
} from './model'

import { receiveDocumentUpdates } from '@reduxjs/waypoint/internal/hydration'
import { createContext, createElement, use, useContext } from 'react'
import { Provider } from 'react-redux'

type Context = {
  snapshot: Promise<DocumentState>
  restore(state: DocumentState): DocumentStore
  record(encoded: FlightRecord): Record<string, unknown>
  presentation?: ServerPresentation | undefined
}
type Params = [string, string | undefined][]

const DocumentContext = createContext<Context | undefined>(undefined)

function useDocument() {
  const context = useContext(DocumentContext)
  if (!context) throw new Error('Missing Waypoint document store.')
  return context
}

/** The store is allocated once, after the first route (or its fallback) becomes presentable.
 * RouteSlot can therefore make progress while the first server snapshot is still pending.
 */
export function createDocumentContext(
  createStore: StoreFactory,
  { snapshot, updates }: FlightDocument,
  onError: (error: unknown) => void,
  presentation?: ServerPresentation,
): Context {
  let store: DocumentStore | undefined
  const records = new WeakMap<FlightRecord, Record<string, unknown>>()

  return {
    presentation,
    snapshot,
    restore(initial) {
      if (!store) {
        store = createStore(initial.waypoint, initial)
        // React-Redux uses the route's serverState for hydration, then reads this live store.
        // Consume later presentations once per document, independently of React's retries.
        void receiveDocumentUpdates(store, updates).catch(onError)
      }
      return store
    },
    record(encoded) {
      let fields = records.get(encoded)
      if (!fields) {
        fields = Object.fromEntries(encoded.entries)
        if (encoded.nullPrototype) Object.setPrototypeOf(fields, null)
        records.set(encoded, fields)
      }
      return fields
    },
  }
}

export function DocumentProvider({ context, children }: { context: Context; children: ReactNode }) {
  return <DocumentContext.Provider value={context}>{children}</DocumentContext.Provider>
}

/** SSR tells the request which route was reached. Hydration replays the result of that presentation. */
export function RouteSlot({ id, slot, result }: { id: number; slot: Slot; result: Promise<ReactNode> }) {
  const { presentation } = useDocument()
  presentation?.reach(id, slot)
  return use(result)
}

function captures(entries: Params): Record<string, string | undefined> {
  // Even an explicitly captured __proto__ must survive Flight and remain an own property.
  const params = Object.fromEntries(entries)
  Object.setPrototypeOf(params, null)
  return params
}

function usePresentationStore(id: number, slot: Slot) {
  const context = useDocument()
  const store = context.restore(use(context.snapshot))
  context.presentation?.delivered(id, slot)
  return store
}

export function Presented({
  id,
  slot,
  snapshot,
  children,
}: {
  id: number
  slot: Slot
  snapshot: DocumentState
  children: ReactNode
}) {
  const store = usePresentationStore(id, slot)
  return (
    <Provider store={store} serverState={snapshot}>
      {children}
    </Provider>
  )
}

type ViewProps = {
  id: number
  file: string
  select?: BrowserSelector | undefined
  component: ComponentType<RouteProps<{ loader: () => Record<string, unknown> }>>
  data: FlightRecord
  loaderData: FlightRecord
  params: Params
  snapshot: DocumentState
  children: ReactNode
}

export function RouteView({ id, component, snapshot, params, ...props }: ViewProps) {
  const store = usePresentationStore(id, 'view')
  const { record } = useDocument()
  const view = createElement(component, {
    data: record(props.data),
    loaderData: record(props.loaderData),
    params: captures(params),
    children: props.children,
  })
  return (
    <Provider store={store} serverState={snapshot}>
      {view}
    </Provider>
  )
}

type BoundaryProps = { id: number; params: Params; snapshot: DocumentState } & (
  | { failed: true; component: ComponentType<ErrorProps> }
  | { failed: false; component: ComponentType<PendingProps> }
)

export function BoundaryView(props: BoundaryProps) {
  const store = usePresentationStore(props.id, props.failed ? 'view' : 'pending')
  const params = captures(props.params)
  const view = props.failed
    ? createElement(props.component, { params, error: { message: 'Unable to load this route.' } })
    : createElement(props.component, { params })
  return (
    <Provider store={store} serverState={props.snapshot}>
      {view}
    </Provider>
  )
}
