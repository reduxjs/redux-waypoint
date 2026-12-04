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

/** Read the document context. Calling this outside a DocumentProvider is an error. */
export function useDocument() {
  const context = useContext(DocumentContext)

  if (!context) throw new Error('Missing Waypoint document store.')

  return context
}

/** Set up the HTML shell and the shared document context for the route tree. */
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

/** Decode the params and search fields this module received from the server. */
export function useRouteInputs(inputs: FlightInputs) {
  const { decodeRecord } = useDocument()
  return useMemo(() => decodeRouteInputs(inputs, decodeRecord), [inputs, decodeRecord])
}

/** Decode the props from this JSX call. Route modules have no caller props. */
export function useCallerInputs(caller?: string) {
  return useMemo(() => (caller === undefined ? undefined : parseComponentInputs(caller)), [caller])
}

const noSubscription = () => () => {}
const afterHydration = () => false
const duringHydration = () => true

/** React uses the server snapshot during SSR and the first hydration render. */
export function useHydrating() {
  return useSyncExternalStore(noSubscription, afterHydration, duringHydration)
}

/** Wait for the store before telling SSR that the slot rendered. */
function useReceivedSlotStore(id: number | undefined, slot: Slot) {
  const context = useDocument()
  const store = use(context.store)

  if (id !== undefined) context.slots?.acknowledge(id, slot)

  return store
}

/** Give server-rendered content its Redux provider and, when needed, a boundary for descendant failures. */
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

/** Render a route or managed component with its selected props and local Error view, if it has one. */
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

  // A new loader record starts a new delivery. An error from the old record shouldn't hide the new content.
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

/** Render Pending or Error with the module's inputs. Neither view needs resolved loader data. */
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
