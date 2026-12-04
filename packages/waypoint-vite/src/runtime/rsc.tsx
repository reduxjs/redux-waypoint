import type { MatchedDocument, ModuleTable, RenderLifetime, RouteNode } from '@reduxjs/waypoint/internal/server'

import type { ComponentModules, ComponentRequest } from './component-request'
import type { ClientViews, DocumentContent, FlightDelivery, FlightDestination, RenderHtml, StoreFactory } from './model'

import { changedSlices } from '@reduxjs/waypoint/internal/hydration'
import { createRequestHandler } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'

import { componentRequest } from './component-request'
import { DocumentSlots } from './document-slots'
import { flightType } from './model'
import { renderRouteChain } from './route-content'
import { StateUpdates } from './state-updates'

/** Serialize a model as a Flight stream, giving every serialized error the same generic digest. */
function encodeFlight(model: DocumentContent | FlightDestination | FlightDelivery, signal: AbortSignal) {
  // Each serialized error reaches the client with this digest.
  return renderToReadableStream(model, { signal, onError: () => 'waypoint-document' })
}

/**
 * Encode the model as its own Flight stream, sent alongside state updates in an outer one.
 * Updates stay open until the model's stream ends, through its last serialized loader field.
 */
function encodeDelivery(
  model: DocumentContent | FlightDestination,
  updates: StateUpdates,
  signal: AbortSignal,
  onContentEnd?: () => void,
) {
  const content = new TransformStream<Uint8Array, Uint8Array>()

  /** Close the state updates and report the content's end, whether it completed, failed, or was aborted. */
  function finish() {
    signal.removeEventListener('abort', finish)
    updates.close()
    onContentEnd?.()
  }

  signal.addEventListener('abort', finish, { once: true })

  try {
    void encodeFlight(model, signal).pipeTo(content.writable, { signal }).then(finish, finish)

    return encodeFlight({ content: content.readable, updates: updates.stream }, signal)
  } catch (error) {
    finish()
    throw error
  }
}

/** Wait for the outer route or a failure it can present. Descendants suspend where React reaches them. */
async function navigationResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  components?: ComponentRequest,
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

  // The browser loads these client references before it presents the destination.
  const clientView = views.get(outerRoute.file)
  const outerModules = clientView ? [outerRoute.module.default, clientView.select, outerRoute.module.Error] : []

  const root = renderRouteChain(document, views)
  const model: FlightDestination = {
    root: components ? components.root(root) : root,
    route: state.waypoint,
    changes: changedSlices(document.initialState, state),
    modules: outerModules.filter(Boolean),
  }

  const updates = new StateUpdates(state)
  updates.follow(store)

  const flight = encodeDelivery(model, updates, lifetime.signal, lifetime.finishSelections)

  return new Response(flight, { headers: { 'Content-Type': flightType, 'Cache-Control': 'no-store' } })
}

/**
 * Stream server-rendered HTML with its Flight delivery inlined for hydration. Slots stay open until React
 * has chosen every view. An unowned failure that settles before the HTML shell lets the handler pick the status.
 */
async function documentResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  renderHtml: RenderHtml,
  components?: ComponentRequest,
): Promise<Response | null> {
  const { signal, onError } = lifetime
  const slots = new DocumentSlots(document.store, components?.render)
  const root = renderRouteChain(document, views, slots)
  const model = slots.content(components ? components.root(root) : root)

  /** Settle every document slot and end selections once React has chosen its views, or on abort or error. */
  function finishSlots() {
    signal.removeEventListener('abort', finishSlots)
    slots.finish()
    lifetime.finishSelections()
  }

  signal.addEventListener('abort', finishSlots, { once: true })

  try {
    const flight = encodeDelivery(model, slots.updates, signal)
    const html = renderHtml(flight, { slots, signal, onError, onAllReady: finishSlots })
    const body = await Promise.race([html, document.rootFailure])
    if (!body) return null

    return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  } catch (error) {
    finishSlots()
    throw error
  }
}

/**
 * Serve a document for ordinary requests and a Flight destination for client navigations.
 * Both responses share a URL, so they vary by the Accept header.
 */
export function createFlightHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  views: ClientViews,
  createStore: StoreFactory,
  renderHtml: RenderHtml,
  componentModules: ComponentModules = new Map(),
) {
  const handle = createRequestHandler(routes, modules, createStore, async (document, lifetime, request) => {
    const isNavigation = request.headers.get('Accept') === flightType
    const components = componentModules.size
      ? componentRequest(document, request, componentModules, !isNavigation)
      : undefined

    if (isNavigation) return navigationResponse(document, views, lifetime, components)

    return documentResponse(document, views, lifetime, renderHtml, components)
  })

  return async (request: Request) => {
    const response = await handle(request)

    response.headers.append('Vary', 'Accept')

    return response
  }
}
