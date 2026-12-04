import type { MatchedDocument, ModuleTable, RenderLifetime, RouteNode } from '@reduxjs/waypoint/internal/server'

import type { ComponentModules, ComponentRequest } from './component-request'
import type { ClientViews, DocumentContent, FlightDelivery, FlightDestination, RenderHtml, StoreFactory } from './model'

import { changedSlices } from '@reduxjs/waypoint/internal/hydration'
import { createRequestHandler } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'

import { ComponentFrameWriter } from './component-frames'
import { componentRequest } from './component-request'
import { deferred } from './deferred'
import { DocumentSlots } from './document-slots'
import { flightType } from './model'
import { discoverNavigationComponents } from './navigation-discovery'
import { renderRouteChain } from './route-content'
import { StateUpdates } from './state-updates'

function encodeFlight(model: DocumentContent | FlightDestination | FlightDelivery, signal: AbortSignal) {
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

/** Wait for the outer route or a failure it can present. Descendants suspend where React reaches them. */
async function navigationResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  renderHtml: RenderHtml,
  revalidate: boolean,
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

  // Include the outer route's client modules so the browser can load them before switching pages.
  const clientView = views.get(outerRoute.file)
  const outerModules = clientView ? [outerRoute.module.default, clientView.select, outerRoute.module.Error] : []

  const root = renderRouteChain(document, views)
  const frames = components && new ComponentFrameWriter(components.render)
  const readiness = revalidate ? deferred<boolean>() : undefined
  const model: FlightDestination = {
    ...(readiness && { refreshReady: readiness.promise }),
    ...(frames && { components: frames.stream }),
    root: components ? components.root(root) : root,
    route: state.waypoint,
    changes: changedSlices(document.initialState, state),
    modules: outerModules.filter(Boolean),
  }

  const updates = new StateUpdates(state)
  updates.follow(store)

  function renderContent() {
    const flight = encodeFlight(model, lifetime.signal)
    return frames || readiness
      ? discoverNavigationComponents(flight, frames, store, lifetime.signal, renderHtml, readiness?.resolve)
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
  renderHtml: RenderHtml,
  components?: ComponentRequest,
): Promise<Response | null> {
  const { signal, onError } = lifetime
  const slots = new DocumentSlots(document.store, components?.render)
  const root = renderRouteChain(document, views, slots)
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
    const flight = encodeDelivery(() => encodeFlight(model, signal), slots.updates, signal)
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
) {
  const handle = createRequestHandler(routes, modules, createStore, async (document, lifetime, request) => {
    const isNavigation = request.headers.get('Accept') === flightType
    const components = componentModules.size
      ? componentRequest(document, request, componentModules, !isNavigation)
      : undefined

    if (isNavigation) {
      const revalidate = request.headers.get('X-Waypoint-Revalidate') === '1'
      return navigationResponse(document, views, lifetime, renderHtml, revalidate, components)
    }

    return documentResponse(document, views, lifetime, renderHtml, components)
  })

  return async (request: Request) => {
    const response = await handle(request)

    response.headers.append('Vary', 'Accept')

    return response
  }
}
