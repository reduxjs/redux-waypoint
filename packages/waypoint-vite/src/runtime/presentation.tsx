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

import { parseComponentInputs } from '@reduxjs/waypoint/internal/selection'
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

import { decodeRouteInputs, publicModuleError } from './model'
import { SelectedRoute } from './selected-route'
import { SelectionErrorBoundary } from './selection-boundary'

const DocumentContext = createContext<DocumentContextValue | undefined>(undefined)

/** The current Waypoint document context. Throws outside a DocumentProvider. */
export function useDocument() {
  const context = useContext(DocumentContext)

  if (!context) throw new Error('Missing Waypoint document store.')

  return context
}

/** Renders the HTML document shell and provides its document context to the route tree. */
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

/** The route's params and search, decoded from their Flight encoding. */
export function useRouteInputs(inputs: FlightInputs) {
  const { decodeRecord } = useDocument()
  return useMemo(() => decodeRouteInputs(inputs, decodeRecord), [inputs, decodeRecord])
}

/** The props a managed component's caller passed, or undefined for a route module. */
export function useCallerInputs(caller?: string) {
  return useMemo(() => (caller === undefined ? undefined : parseComponentInputs(caller)), [caller])
}

const noSubscription = () => () => {}
const afterHydration = () => false
const duringHydration = () => true

/** True while React renders on the server or hydrates server HTML. False for any other client render. */
export function useHydrating() {
  return useSyncExternalStore(noSubscription, afterHydration, duringHydration)
}

/** Suspends for the document store and, during SSR, acknowledges that this route slot rendered. */
function useReceivedSlotStore(id: number | undefined, slot: Slot) {
  const context = useDocument()
  const store = use(context.store)

  if (id !== undefined) context.slots?.acknowledge(id, slot)

  return store
}

/** Wraps server-rendered slot content in the document store, optionally with its own error boundary. */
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

type ModuleViewProps = {
  caller?: string
  id?: number
  file: string
  select?: BrowserSelector | undefined
  component: ComponentType<ViewFields>
  Error?: ComponentType<ErrorProps<InputSchemas>> | undefined
  data: FlightRecord
  loaderData: FlightRecord
  inputs: FlightInputs
  snapshot: DocumentState | undefined
  children?: ReactNode
}

/** Renders a route or managed component's client view, applying its selector and Error boundary if any. */
export function ModuleView({
  id,
  caller,
  file,
  select,
  component,
  Error: ErrorView,
  data,
  loaderData,
  inputs: encodedInputs,
  snapshot,
  children,
}: ModuleViewProps) {
  const store = useReceivedSlotStore(id, 'view')
  const { reader, decodeRecord } = useDocument()
  const inputs = useRouteInputs(encodedInputs)
  const callerProps = useCallerInputs(caller)

  const fields = {
    data: decodeRecord(data),
    loaderData: decodeRecord(loaderData),
    children,
  }

  const view = select ? (
    <SelectedRoute
      {...fields}
      inputs={inputs}
      caller={callerProps}
      file={file}
      select={select}
      component={component}
      store={store}
      snapshot={snapshot}
      reader={reader}
    />
  ) : (
    createElement(component, { ...fields, ...callerProps, ...inputs })
  )

  // Each delivery brings a new loader record, which releases a failure claimed during the previous one.
  const content = ErrorView ? (
    <SelectionErrorBoundary
      delivery={loaderData}
      fallback={<ErrorView {...callerProps} {...inputs} error={publicModuleError(caller !== undefined)} />}
    >
      {view}
    </SelectionErrorBoundary>
  ) : (
    view
  )

  return (
    <Provider store={store} serverState={snapshot ?? store.getState()}>
      {content}
    </Provider>
  )
}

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
  const context = useDocument()
  const routeInputs = useRouteInputs(inputs)
  const hydrating = useHydrating()

  if (hydrating) return initial

  // A server-only route cannot produce a new Pending view in the browser. Its
  // fallback suspends too, letting React continue to an enclosing live boundary.
  if (!Pending) throw context.reader.waitFor()

  return (
    <Provider store={use(context.store)}>
      <Pending {...routeInputs} />
    </Provider>
  )
}

type BoundaryViewProps = {
  id?: number
  caller?: string
  inputs: FlightInputs
  snapshot: DocumentState | undefined
} & (
  | { failed: true; component: ComponentType<ErrorProps<InputSchemas>> }
  | { failed: false; component: ComponentType<PendingProps<InputSchemas>> }
)

/** Renders a client view's Pending fallback or Error view with its decoded inputs. */
export function BoundaryView(props: BoundaryViewProps) {
  const store = useReceivedSlotStore(props.id, props.failed ? 'view' : 'pending')
  const inputs = useRouteInputs(props.inputs)
  const callerProps = useCallerInputs(props.caller)

  const viewProps = { ...callerProps, ...inputs }
  const view = props.failed
    ? createElement(props.component, { ...viewProps, error: publicModuleError(props.caller !== undefined) })
    : createElement(props.component, viewProps)

  return (
    <Provider store={store} serverState={props.snapshot ?? store.getState()}>
      {view}
    </Provider>
  )
}
