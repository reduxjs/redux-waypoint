import type { RequestMiddleware } from '@reduxjs/waypoint'
import type {
  ComponentCall,
  ComponentDocument,
  ComponentEndpoint,
  MatchedDocument,
  ModuleTable,
  RenderDocument,
  RenderLifetime,
  RouteNode,
} from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ComponentModules, ComponentRequest } from './component-request'
import type {
  ClientViews,
  ComponentContent,
  DocumentContent,
  FlightDelivery,
  FlightDestination,
  RefreshCheckpoint,
  RenderHtml,
  StoreFactory,
} from './model'
import type { RouteScopeClient } from './presentation'

import { stateChanges, withoutQuerySlices } from '@reduxjs/waypoint/internal/hydration'
import { RouteLocationProvider } from '@reduxjs/waypoint/internal/navigation'
import { componentHeader } from '@reduxjs/waypoint/internal/selection'
import { createRequestHandler, originalFields, readRefreshComponents } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'

import { ComponentFrameWriter } from './component-frames'
import { componentRequest } from './component-request'
import { ShownFrame } from './component-view'
import { deferred } from './deferred'
import { DocumentSlots } from './document-slots'
import { createFlightRecordEncoder, encodeRouteInputs, flightType } from './model'
import { discoverNavigationComponents } from './navigation-discovery'
import { RouteScope } from './presentation'
import { renderRouteChain } from './route-content'
import { StateUpdates } from './state-updates'

function encodeFlight(
  model: DocumentContent | FlightDestination | FlightDelivery | ComponentContent,
  signal: AbortSignal,
) {
  // Each serialized error reaches the client with this digest.
  return renderToReadableStream(model, { signal, onError: () => 'waypoint-document' })
}

/**
 * Send content and Redux updates as two streams in one Flight response. Keep sending updates until Flight
 * finishes encoding the last loader field, since deferred work can still dispatch.
 */
function encodeDelivery(
  renderContent: () => ReadableStream<Uint8Array>,
  updates: StateUpdates,
  signal: AbortSignal,
  onContentEnd?: () => void,
) {
  const content = new TransformStream<Uint8Array, Uint8Array>()

  function finish() {
    signal.removeEventListener('abort', finish)
    updates.close()
    onContentEnd?.()
  }

  signal.addEventListener('abort', finish, { once: true })

  try {
    void renderContent().pipeTo(content.writable, { signal }).then(finish, finish)

    return encodeFlight({ content: content.readable, updates: updates.stream }, signal)
  } catch (error) {
    finish()
    throw error
  }
}

type FlightRecordEncoder = ReturnType<typeof createFlightRecordEncoder>

type PresentedRoute = { route: MatchedDocument['routes'][number]; client?: RouteScopeClient | undefined }

/**
 * A shown frame's views can read the routes above them. Wait for the client routes the page presents, from the root
 * until one fails, and give the frames what each route's view renders. The tree reaches a route below a server-only
 * route only if that route's Server Component renders its children, so the scope ends at the first server-only route
 * and never sends or waits for data the page might not render. The tree's encoder lets Flight send each record once.
 */
async function PresentedRoutes({
  document,
  views,
  encodeRecord,
  children,
}: {
  document: MatchedDocument
  views: ClientViews
  encodeRecord: FlightRecordEncoder
  children: ReactNode
}) {
  const presented: PresentedRoute[] = []

  for (const route of document.routes) {
    if (!views.has(route.file)) {
      presented.push({ route })
      break
    }

    let outcome = route.present('module')
    while (outcome.status === 'pending') {
      await document.waitForChange()
      outcome = route.present('module')
    }

    if (outcome.status === 'failed') break

    const client = {
      data: encodeRecord(outcome.fields.data),
      loaderData: encodeRecord(outcome.fields.loaderData, () => originalFields(outcome.record)),
      inputs: encodeRouteInputs(route.inputs, encodeRecord),
    }
    presented.push({ route, client })
  }

  return presented.reduceRight<ReactNode>((content, { route, client }) => {
    const place = { kind: route.node.kind, pattern: route.node.pattern, file: route.file }

    return (
      <RouteScope route={place} client={client}>
        {content}
      </RouteScope>
    )
  }, children)
}

/**
 * Discovery renders the frames a refresh names beside the route tree. Give them the tree's component scope, so a
 * managed component inside one reaches its own frame, the location of the destination's deepest route, and the routes
 * the page presents.
 */
function shownContent(
  components: ComponentRequest,
  document: MatchedDocument,
  keys: readonly string[],
  views: ClientViews,
  encodeRecord: FlightRecordEncoder,
) {
  // A matched destination always has at least one node in its ancestor chain.
  const deepestRoute = document.routes.at(-1)!

  return components.root(
    <RouteLocationProvider location={deepestRoute.location}>
      <PresentedRoutes document={document} views={views} encodeRecord={encodeRecord}>
        {keys.map((key) => (
          <ShownFrame key={key} frameKey={key} />
        ))}
      </PresentedRoutes>
    </RouteLocationProvider>,
  )
}

/** Wait for the outer route or a failure it can present. Descendants suspend where React reaches them. */
async function navigationResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  updates: StateUpdates,
  renderHtml: RenderHtml,
  revalidate: boolean,
  components?: ComponentRequest,
  shown: readonly ComponentCall[] = [],
): Promise<Response | null> {
  // A matched destination always has at least one node in its ancestor chain.
  const outerRoute = document.routes[0]!

  let outerOutcome = outerRoute.present('module')
  while (outerOutcome.status === 'pending') {
    await document.waitForChange()
    outerOutcome = outerRoute.present('module')
  }

  lifetime.signal.throwIfAborted()
  if (outerOutcome.status === 'failed' && !outerRoute.owner.boundary) return null

  const { store } = document
  const state = store.getState()

  // Include the outer route's client modules so the browser can load them before switching pages.
  const clientView = views.get(outerRoute.file)
  const outerModules = clientView ? [outerRoute.module.default, clientView.select, outerRoute.module.Error] : []

  const encodeRecord = createFlightRecordEncoder()
  const root = renderRouteChain(document, views, updates, undefined, encodeRecord)
  const frames = components && new ComponentFrameWriter(components.render)

  // A refresh renders the components the page shows, including those the browser loaded on its own, and commits once
  // their content is ready. A navigation frame has the same key.
  const shownFrames: string[] = []
  for (const { file, caller } of frames ? shown : []) {
    const key = JSON.stringify([file, caller])
    frames?.reach(key, file, caller)
    shownFrames.push(key)
  }
  const checkpoint = revalidate ? deferred<RefreshCheckpoint | null>() : undefined
  const model: FlightDestination = {
    ...(checkpoint && { refreshCheckpoint: checkpoint.promise }),
    ...(frames && { components: frames.stream }),
    root: components ? components.root(root) : root,
    ...(components &&
      shownFrames.length > 0 && { shown: shownContent(components, document, shownFrames, views, encodeRecord) }),
    route: state.waypoint,
    changes: checkpoint ? { slices: {} } : stateChanges(document.initialState, state),
    modules: outerModules.filter(Boolean),
  }

  if (!checkpoint) updates.follow()

  /**
   * Dispatches during SSR discovery belong to the refreshed tree's initial commit.
   * Subscribe at that same snapshot so the stream starts with the next dispatch.
   */
  function finishRefresh(successful: boolean) {
    if (!checkpoint) return
    if (!successful) {
      checkpoint.resolve(null)
      return
    }

    const state = store.getState()
    updates.follow()
    checkpoint.resolve({ state: withoutQuerySlices(state), changes: stateChanges(document.initialState, state) })
  }

  function renderContent() {
    const flight = encodeFlight(model, lifetime.signal)
    return frames || checkpoint
      ? discoverNavigationComponents(flight, frames, store, lifetime.signal, renderHtml, finishRefresh)
      : flight
  }

  const body = encodeDelivery(renderContent, updates, lifetime.signal, lifetime.finishSelections)
  return new Response(body, { headers: { 'Content-Type': flightType, 'Cache-Control': 'no-store' } })
}

/**
 * Stream HTML with the Flight data the browser needs for hydration. Keep the slots available while React chooses
 * what to render. If a failure has no Error boundary and the HTML shell hasn't started, the handler can still
 * return a 500.
 */
async function documentResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  updates: StateUpdates,
  renderHtml: RenderHtml,
  components?: ComponentRequest,
): Promise<Response | null> {
  const { signal, onError } = lifetime
  const slots = new DocumentSlots(document.store, document.initialState, updates, components?.render)
  const root = renderRouteChain(document, views, updates, slots)
  const model = slots.content(components ? components.root(root) : root)

  /**
   * Once React has chosen the views, release the remaining slots and stop observing selections. Do the same if
   * rendering fails or the request ends early.
   */
  function finishSlots() {
    signal.removeEventListener('abort', finishSlots)
    slots.finish()
    lifetime.finishSelections()
  }

  signal.addEventListener('abort', finishSlots, { once: true })

  try {
    const flight = encodeDelivery(() => encodeFlight(model, signal), updates, signal)
    const complete = document.rendering === 'complete'
    const html = renderHtml(flight, { slots, signal, onError, onAllReady: finishSlots, complete })
    const body = await Promise.race([html, document.rootFailure])
    if (!body) return null

    return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  } catch (error) {
    finishSlots()
    throw error
  }
}

/** Slices a component left out of its responses, by filename. Each is reported once per server process. */
const reportedSlices = new Set<string>()

function reportDroppedSlices(file: string) {
  return (keys: readonly string[]) => {
    for (const key of keys) {
      const id = JSON.stringify([file, key])
      if (reportedSlices.has(id)) continue

      reportedSlices.add(id)
      console.error(
        `Managed component "${file}" changed Redux slice "${key}" while loading for the browser. Only RTK Query ` +
          'results reach the browser from a component request, so the browser keeps its own value.',
      )
    }
  }
}

/**
 * Answer a component request with the component's content and the RTK Query results its loader settles. No route
 * loader seeded the store, so the update stream follows it from the start and the view waits for every result before
 * it.
 */
async function componentResponse(
  { file, caller }: ComponentCall,
  document: ComponentDocument,
  lifetime: RenderLifetime,
  request: Request,
  modules: ComponentModules,
) {
  const updates = new StateUpdates(document.store, reportDroppedSlices(file))
  updates.follow()

  const components = componentRequest(document, request, modules, updates, false)
  const model: ComponentContent = { component: components.render(file, caller) }

  const body = encodeDelivery(
    () => encodeFlight(model, lifetime.signal),
    updates,
    lifetime.signal,
    lifetime.finishSelections,
  )
  return new Response(body, { headers: { 'Content-Type': flightType, 'Cache-Control': 'no-store' } })
}

/** Only a component with a loader and a `props` schema can load for the browser. Check the schema at startup. */
function loadableComponents(componentModules: ComponentModules) {
  const loadable = new Set<string>()

  for (const [file, { data }] of componentModules) {
    if (!Object.hasOwn(data, 'props')) continue

    const schema: unknown = data.props
    const standard: unknown =
      typeof schema === 'object' && schema !== null ? Reflect.get(schema, '~standard') : undefined
    const validate: unknown =
      typeof standard === 'object' && standard !== null ? Reflect.get(standard, 'validate') : undefined
    if (typeof validate !== 'function') {
      throw new TypeError(`Managed component "${file}" must export props as a Standard Schema.`)
    }
    if (typeof data.loader !== 'function') {
      throw new TypeError(`Managed component "${file}" exports props but has no loader to run with them.`)
    }

    loadable.add(file)
  }

  return loadable
}

/**
 * Return HTML for a document request and Flight for a client navigation. Set `Vary: Accept` so caches can
 * distinguish the two responses at the same URL.
 */
export function createFlightHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  views: ClientViews,
  createStore: StoreFactory,
  renderHtml: RenderHtml,
  componentModules: ComponentModules = new Map(),
  middleware: readonly RequestMiddleware[] = [],
) {
  // Only a client route view receives the `actions` prop. A server-only route's component never runs in the browser.
  for (const [file, module] of Object.entries(modules)) {
    if (!views.has(file) && Object.hasOwn(module, 'actions')) {
      throw new Error(`Server-only route "${file}" cannot export actions; declare them in a route with a client view.`)
    }
  }

  const loadable = loadableComponents(componentModules)
  const isLoadable = (file: string) => loadable.has(file)

  const render: RenderDocument = async (document, lifetime, request) => {
    const isNavigation = request.headers.get('Accept') === flightType
    const updates = new StateUpdates(document.store)
    const components = componentModules.size
      ? componentRequest(document, request, componentModules, updates, !isNavigation)
      : undefined

    if (isNavigation) {
      const revalidate = request.headers.get('X-Waypoint-Revalidate') === '1'
      const shown = revalidate ? readRefreshComponents(request, isLoadable) : []
      return navigationResponse(document, views, lifetime, updates, renderHtml, revalidate, components, shown)
    }

    return documentResponse(document, views, lifetime, updates, renderHtml, components)
  }

  const endpoint: ComponentEndpoint | undefined = loadable.size
    ? {
        isLoadable,
        render: (call, document, lifetime, request) =>
          componentResponse(call, document, lifetime, request, componentModules),
      }
    : undefined

  // A client route's selector also runs in the browser, which has none of a server-only route's data.
  const browserFiles = new Set(views.keys())
  const handle = createRequestHandler(routes, modules, createStore, render, middleware, endpoint, browserFiles)

  return async (request: Request) => {
    const response = await handle(request)

    response.headers.append('Vary', 'Accept')
    // A component request asks the same URL with the same Accept, so a cache must tell the two apart. Without an
    // endpoint the handler still answers that request with a 404.
    response.headers.append('Vary', componentHeader)

    return response
  }
}
