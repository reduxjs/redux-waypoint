import type { ErrorProps, PendingProps } from '@reduxjs/waypoint'
import type { InputSchemas } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType, ReactNode } from 'react'

import type { DocumentContextValue } from './document-context'
import type {
  BrowserSelector,
  DocumentSlot,
  DocumentState,
  DocumentStore,
  FlightInputs,
  FlightRecord,
  Slot,
} from './model'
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

import { decodeRouteInputs, publicRouteError } from './model'
import { SelectedRoute } from './selected-route'
import { SelectionErrorBoundary } from './selection-boundary'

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

/** Keep the same React position when a hydrated SSR slot receives a ready navigation view. */
export function RouteSlot(props: DocumentSlot | { children: ReactNode }) {
  const { slots } = useDocument()

  if ('children' in props) return props.children
  slots?.request(props.id, props.slot)

  return use(props.result)
}

function useRouteInputs(inputs: FlightInputs) {
  const { decodeRecord } = useDocument()
  return useMemo(() => decodeRouteInputs(inputs, decodeRecord), [inputs, decodeRecord])
}

function useReceivedSlotStore(id: number, slot: Slot) {
  const context = useDocument()
  const store = use(context.store)

  context.slots?.acknowledge(id, slot)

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
  const store = useReceivedSlotStore(id, slot)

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
  Error?: ComponentType<ErrorProps<InputSchemas>> | undefined
  data: FlightRecord
  loaderData: FlightRecord
  inputs: FlightInputs
  snapshot: DocumentState | undefined
  children: ReactNode
}

export function RouteView({ id, file, select, component, Error: ErrorView, snapshot, ...props }: ViewProps) {
  const store = useReceivedSlotStore(id, 'view')
  const { reader, decodeRecord } = useDocument()
  const inputs = useRouteInputs(props.inputs)

  const fields = {
    data: decodeRecord(props.data),
    loaderData: decodeRecord(props.loaderData),
    children: props.children,
  }

  const view = select ? (
    <SelectedRoute
      {...fields}
      inputs={inputs}
      file={file}
      select={select}
      component={component}
      store={store}
      snapshot={snapshot}
      reader={reader}
    />
  ) : (
    createElement(component, { ...fields, ...inputs })
  )

  return (
    <Provider store={store} serverState={snapshot ?? store.getState()}>
      {ErrorView ? (
        <SelectionErrorBoundary
          delivery={props.loaderData}
          fallback={<ErrorView {...inputs} error={publicRouteError()} />}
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
  inputs,
}: {
  initial: ReactNode
  component: ComponentType<PendingProps<InputSchemas>> | undefined
  inputs: FlightInputs
}) {
  const document = useDocument()
  const parsed = useRouteInputs(inputs)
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
      <Pending {...parsed} />
    </Provider>
  )
}

type BoundaryProps = { id: number; inputs: FlightInputs; snapshot: DocumentState | undefined } & (
  | { failed: true; component: ComponentType<ErrorProps<InputSchemas>> }
  | { failed: false; component: ComponentType<PendingProps<InputSchemas>> }
)

export function BoundaryView(props: BoundaryProps) {
  const store = useReceivedSlotStore(props.id, props.failed ? 'view' : 'pending')
  const inputs = useRouteInputs(props.inputs)
  const view = props.failed
    ? createElement(props.component, { ...inputs, error: publicRouteError() })
    : createElement(props.component, inputs)

  return (
    <Provider store={store} serverState={props.snapshot ?? store.getState()}>
      {view}
    </Provider>
  )
}
