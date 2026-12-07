import type { ErrorProps, PendingProps } from '@reduxjs/waypoint'
import type { RouteEntry } from '@reduxjs/waypoint/internal/navigation'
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
import type { RouteActions } from './route-actions'
import type { ViewFields } from './selected-route'

import { useRevalidate } from '@reduxjs/waypoint'
import { RouteDataProvider } from '@reduxjs/waypoint/internal/navigation'
import { createRouteEntry, fixedRouteView, parseComponentInputs } from '@reduxjs/waypoint/internal/selection'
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
import { useRouteActions } from './route-actions'
import { SelectedRoute, ShownRoute } from './selected-route'
import { DiscoveryFailure, SelectionErrorBoundary } from './selection-boundary'

const DocumentContext = createContext<DocumentContextValue | undefined>(undefined)

/**
 * The retry for content that the browser loaded with a request of its own. Its Error views load the component again,
 * where other content refreshes the page.
 */
export const ComponentRetry = createContext<(() => void) | undefined>(undefined)

/** Retry the failed request: the component's own, or the page's. */
function useRetry() {
  const revalidate = useRevalidate()
  return useContext(ComponentRetry) ?? revalidate
}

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
  }, [browserStore, context.reader])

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

/** Render a component response's content, whose views wait for that response's own update frames. */
export function DeliveredComponent({
  updates,
  children,
}: {
  updates: DocumentContextValue['updates']
  children: ReactNode
}) {
  const context = useDocument()
  const delivered = useMemo(() => ({ ...context, updates }), [context, updates])

  return <DocumentContext.Provider value={delivered}>{children}</DocumentContext.Provider>
}

/** Keep the same React position when a hydrated SSR slot receives a ready navigation view. */
export function RouteSlot(props: DocumentSlot | { children: ReactNode }) {
  const { slots } = useDocument()

  if ('children' in props) return props.children

  slots?.request(props.id, props.slot)
  return use(props.result)
}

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

/**
 * Document SSR and hydration use the snapshot for this presentation. During discovery a descendant
 * can retry after a loader dispatch, so omit serverState to let useSelector read the request store.
 * In the browser, first wait for the store to apply the `through` update frames the server sent before this view.
 */
function useSlotProviderProps(
  id: number | undefined,
  slot: Slot,
  snapshot: DocumentState | undefined,
  through: number,
) {
  const context = useDocument()
  const store = use(context.store)

  const updating = context.updates?.reached(through)
  if (updating) use(updating)

  if (id !== undefined) context.slots?.acknowledge(id, slot)

  return context.discoveringComponents ? { store } : { store, serverState: snapshot ?? store.getState() }
}

/** Give server-rendered content its Redux provider and, when needed, a boundary for descendant failures. */
export function Presented({
  id,
  slot,
  snapshot,
  through,
  children,
  ownsErrors,
  failed,
  route,
}: {
  id: number
  slot: Slot
  snapshot: DocumentState | undefined
  through: number
  failed?: boolean
  ownsErrors?: boolean
  /** A server-only route's view. Its data stays on the server, so the routes below it learn only where it is. */
  route?: RouteEntry | undefined
  children: ReactNode
}) {
  const reportFailure = useContext(DiscoveryFailure)
  if (failed) reportFailure?.()

  const provider = useSlotProviderProps(id, slot, snapshot, through)
  const content = ownsErrors ? (
    <SelectionErrorBoundary delivery={children}>{children}</SelectionErrorBoundary>
  ) : (
    children
  )

  return (
    <Provider {...provider}>
      {route ? <RouteDataProvider route={route}>{content}</RouteDataProvider> : content}
    </Provider>
  )
}

/** Where a client route sits in the route tree. Managed components have none. */
type RoutePlace = Pick<RouteEntry, 'kind' | 'pattern'>

/** Describe a client route to the routes below it, with the inputs and loader record of this delivery. */
function useRouteEntry(
  place: RoutePlace | undefined,
  file: string,
  inputs: ReturnType<typeof useRouteInputs>,
  loaderData: Record<string, unknown>,
) {
  const { reader } = useDocument()
  const kind = place?.kind
  const pattern = place?.pattern

  return useMemo(
    () =>
      kind && pattern !== undefined ? createRouteEntry({ kind, pattern }, file, inputs, loaderData, reader) : undefined,
    [kind, pattern, file, inputs, loaderData, reader],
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
  actions?: RouteActions | undefined
  snapshot: DocumentState | undefined
  through: number
  route?: RoutePlace | undefined
  children?: ReactNode
}

export function ModuleView({
  id,
  caller,
  route: place,
  file,
  select,
  component,
  Error: ErrorView,
  data,
  loaderData,
  inputs: encodedInputs,
  actions: declaredActions,
  snapshot,
  through,
  children,
}: ModuleViewProps) {
  const retry = useRetry()
  const provider = useSlotProviderProps(id, 'view', snapshot, through)
  const { reader, pageIdentity, decodeRecord, discoveringComponents } = useDocument()
  const inputs = useRouteInputs(encodedInputs)
  const callerProps = useCallerInputs(caller)
  const actions = useRouteActions(declaredActions)

  const fields = {
    data: decodeRecord(data),
    loaderData: decodeRecord(loaderData),
    ...(actions && { actions }),
    children,
  }
  const route = useRouteEntry(place, file, inputs, fields.loaderData)
  const fixedView = useMemo(
    () => (select ? undefined : fixedRouteView({ data: fields.data, loaderData: fields.loaderData })),
    [select, fields.data, fields.loaderData],
  )

  const view = select ? (
    <SelectedRoute
      {...fields}
      inputs={inputs}
      caller={callerProps}
      route={route}
      file={file}
      select={select}
      component={component}
      store={provider.store}
      snapshot={snapshot}
      reader={reader}
      pageIdentity={pageIdentity}
      discoveringComponents={discoveringComponents}
    />
  ) : (
    <ShownRoute route={route} view={fixedView}>
      {createElement(component, { ...fields, ...callerProps, ...inputs })}
    </ShownRoute>
  )

  // A new loader record starts a new delivery. An error from the old record shouldn't hide the new content.
  const content = ErrorView ? (
    <SelectionErrorBoundary
      delivery={loaderData}
      fallback={(retryable) => (
        <ErrorView
          {...callerProps}
          {...inputs}
          {...(retryable ? { retry } : {})}
          error={publicModuleError(caller !== undefined)}
        />
      )}
    >
      {view}
    </SelectionErrorBoundary>
  ) : (
    view
  )

  return <Provider {...provider}>{content}</Provider>
}

/** What a client route's view renders. A server-only route's data stays on the server. */
export type RouteScopeClient = { data: FlightRecord; loaderData: FlightRecord; inputs: FlightInputs }

type RouteScopeProps = {
  route: Omit<RouteEntry, 'record'>
  client?: RouteScopeClient | undefined
  children: ReactNode
}

/** Give content outside the route tree, like the frames a refresh renders beside it, a route the page presents. */
export function RouteScope({ route, client, children }: RouteScopeProps) {
  const { decodeRecord, reader } = useDocument()

  const { entry, view } = useMemo(() => {
    if (!client) return { entry: route, view: undefined }

    const inputs = decodeRouteInputs(client.inputs, decodeRecord)
    const loaderData = decodeRecord(client.loaderData)

    // Discovery renders what the server selected.
    return {
      entry: createRouteEntry(route, route.file, inputs, loaderData, reader),
      view: fixedRouteView({ data: decodeRecord(client.data), loaderData }),
    }
  }, [route, client, decodeRecord, reader])

  return (
    <RouteDataProvider route={entry} view={view}>
      {children}
    </RouteDataProvider>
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
  through: number
} & (
  | { failed: true; retryable?: boolean; component: ComponentType<ErrorProps<InputSchemas>> }
  | { failed: false; component: ComponentType<PendingProps<InputSchemas>> }
)

/** Render Pending or Error with the module's inputs. Neither view needs resolved loader data. */
export function BoundaryView(props: BoundaryViewProps) {
  const retry = useRetry()
  const reportFailure = useContext(DiscoveryFailure)
  if (props.failed) reportFailure?.()

  const provider = useSlotProviderProps(props.id, props.failed ? 'view' : 'pending', props.snapshot, props.through)
  const inputs = useRouteInputs(props.inputs)
  const callerProps = useCallerInputs(props.caller)

  const viewProps = { ...callerProps, ...inputs }
  const view = props.failed
    ? createElement(props.component, {
        ...viewProps,
        ...(props.retryable ? { retry } : {}),
        error: publicModuleError(props.caller !== undefined),
      })
    : createElement(props.component, viewProps)

  return <Provider {...provider}>{view}</Provider>
}
