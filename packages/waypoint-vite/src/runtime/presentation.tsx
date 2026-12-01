'use client'

import type { ErrorProps, PendingProps } from '@reduxjs/waypoint'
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
import type { ViewFields } from './selected-route'

import { receiveDocumentUpdates } from '@reduxjs/waypoint/internal/hydration'
import { createPromiseReader } from '@reduxjs/waypoint/internal/selection'
import { createContext, createElement, use, useContext, useMemo, useSyncExternalStore } from 'react'
import { Provider } from 'react-redux'

import { SelectedRoute } from './selected-route'
import { SelectionBoundary } from './selection-boundary'

type Context = {
  reader: ReturnType<typeof createPromiseReader>
  store: Promise<DocumentStore>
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
  // Initial Redux dispatches belong to the document, outside React's render phase.
  const store = Promise.resolve(snapshot).then((initial) => {
    const restored = createStore(initial.waypoint, initial)
    void receiveDocumentUpdates(restored, updates).catch(onError)
    return restored
  })
  void store.catch(onError)
  const records = new WeakMap<FlightRecord, Record<string, unknown>>()

  return {
    reader: createPromiseReader(),
    presentation,
    store,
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
  const store = use(context.store)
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
  component: ComponentType<ViewFields>
  Pending?: ComponentType<PendingProps> | undefined
  Error?: ComponentType<ErrorProps> | undefined
  data: FlightRecord
  loaderData: FlightRecord
  params: Params
  snapshot: DocumentState
  children: ReactNode
}

export function RouteView({ id, file, select, component, Pending, Error: ErrorView, snapshot, ...props }: ViewProps) {
  const store = usePresentationStore(id, 'view')
  const { reader, record } = useDocument()
  const params = useMemo(() => captures(props.params), [props.params])
  const fields = { data: record(props.data), loaderData: record(props.loaderData), children: props.children, params }
  const view = select ? (
    <SelectedRoute
      {...fields}
      file={file}
      select={select}
      component={component}
      store={store}
      snapshot={snapshot}
      reader={reader}
    />
  ) : (
    createElement(component, fields)
  )

  return (
    <Provider store={store} serverState={snapshot}>
      {Pending || ErrorView ? (
        <SelectionBoundary
          pending={Pending && <Pending params={params} />}
          failed={ErrorView && <ErrorView params={params} error={{ message: 'Unable to load this route.' }} />}
        >
          {view}
        </SelectionBoundary>
      ) : (
        view
      )}
    </Provider>
  )
}

const noSubscription = () => () => {}

/** A native use() in a client component can suspend long after SSR discarded its fallback slot. */
export function PendingSlot({
  initial,
  component: Pending,
  params,
}: {
  initial: ReactNode
  component: ComponentType<PendingProps>
  params: Params
}) {
  const document = useDocument()
  const hydrating = useSyncExternalStore(
    noSubscription,
    () => false,
    () => true,
  )
  if (hydrating) return initial

  return (
    <Provider store={use(document.store)}>
      <Pending params={captures(params)} />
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
