import type { ErrorProps, PendingProps } from '@reduxjs/waypoint'
import type { ComponentType, ReactNode } from 'react'

import type { DocumentContextValue } from './document-context'
import type { BrowserSelector, DocumentState, DocumentStore, FlightRecord, Slot } from './model'
import type { ViewFields } from './selected-route'

import {
  createContext,
  createElement,
  Suspense,
  use,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react'
import { Provider } from 'react-redux'

import { publicRouteError } from './model'
import { SelectedRoute } from './selected-route'
import { SelectionErrorBoundary } from './selection-boundary'

type Params = [string, string | undefined][]

const DocumentContext = createContext<DocumentContextValue | undefined>(undefined)

function useDocument() {
  const context = useContext(DocumentContext)

  if (!context) throw new Error('Missing Waypoint document store.')

  return context
}

export function DocumentProvider({
  context,
  browserStore,
  children,
}: {
  context: DocumentContextValue
  browserStore?: DocumentStore
  children: ReactNode
}) {
  useEffect(() => {
    if (browserStore) return context.reader.observeStore(browserStore)
  }, [browserStore, context])

  return (
    <DocumentContext.Provider value={context}>
      <Suspense fallback={null}>
        <html>
          <head>
            <meta charSet="utf-8" />
          </head>
          <body>
            <SelectionErrorBoundary delivery={children} fallback={<h1>Internal Server Error</h1>}>
              {children}
            </SelectionErrorBoundary>
          </body>
        </html>
      </Suspense>
    </DocumentContext.Provider>
  )
}

type SlotProps = { id: number; slot: Slot } & ({ result: Promise<ReactNode> } | { children: ReactNode })

/** Keep the same React position when a hydrated SSR slot receives a ready navigation view. */
export function RouteSlot(props: SlotProps) {
  const { presentation } = useDocument()

  if ('children' in props) return props.children
  presentation?.reach(props.id, props.slot)

  return use(props.result)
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
  ownsErrors,
}: {
  id: number
  slot: Slot
  snapshot: DocumentState | undefined
  ownsErrors?: boolean
  children: ReactNode
}) {
  const store = usePresentationStore(id, slot)

  return (
    <Provider store={store} serverState={snapshot ?? store.getState()}>
      {ownsErrors ? <SelectionErrorBoundary delivery={children}>{children}</SelectionErrorBoundary> : children}
    </Provider>
  )
}

type ViewProps = {
  id: number
  file: string
  select?: BrowserSelector | undefined
  component: ComponentType<ViewFields>
  Error?: ComponentType<ErrorProps> | undefined
  data: FlightRecord
  loaderData: FlightRecord
  params: Params
  snapshot: DocumentState | undefined
  children: ReactNode
}

export function RouteView({ id, file, select, component, Error: ErrorView, snapshot, ...props }: ViewProps) {
  const store = usePresentationStore(id, 'view')
  const { reader, decodeRecord } = useDocument()
  const params = useMemo(() => captures(props.params), [props.params])

  const fields = {
    data: decodeRecord(props.data),
    loaderData: decodeRecord(props.loaderData),
    children: props.children,
    params,
  }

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
    <Provider store={store} serverState={snapshot ?? store.getState()}>
      {ErrorView ? (
        <SelectionErrorBoundary
          delivery={props.loaderData}
          fallback={<ErrorView params={params} error={publicRouteError()} />}
        >
          {view}
        </SelectionErrorBoundary>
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
  component: ComponentType<PendingProps> | undefined
  params: Params
}) {
  const document = useDocument()
  const hydrating = useSyncExternalStore(
    noSubscription,
    () => false,
    () => true,
  )

  if (hydrating) return initial

  // A server-only route cannot produce a new Pending view in the browser. Its
  // fallback suspends too, letting React continue to an enclosing live boundary.
  if (!Pending) throw document.reader.waitFor()

  return (
    <Provider store={use(document.store)}>
      <Pending params={captures(params)} />
    </Provider>
  )
}

type BoundaryProps = { id: number; params: Params; snapshot: DocumentState | undefined } & (
  | { failed: true; component: ComponentType<ErrorProps> }
  | { failed: false; component: ComponentType<PendingProps> }
)

export function BoundaryView(props: BoundaryProps) {
  const store = usePresentationStore(props.id, props.failed ? 'view' : 'pending')
  const params = captures(props.params)
  const view = props.failed
    ? createElement(props.component, { params, error: publicRouteError() })
    : createElement(props.component, { params })

  return (
    <Provider store={store} serverState={props.snapshot ?? store.getState()}>
      {view}
    </Provider>
  )
}
