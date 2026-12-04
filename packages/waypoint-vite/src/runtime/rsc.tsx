import type { MatchedDocument, ModuleTable, RenderLifetime, RouteNode } from '@reduxjs/waypoint/internal/server'

import type { ComponentModules } from './component-request'
import type { ClientViews, FlightDestination, DocumentContent, FlightDelivery, RenderHtml, StoreFactory } from './model'

import { changedSlices } from '@reduxjs/waypoint/internal/hydration'
import { createRequestHandler } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'

import { componentRequest } from './component-request'
import { DocumentSlots } from './document-slots'
import { flightType } from './model'
import { renderRouteChain } from './route-content'
import { StateUpdates } from './state-updates'

function encodeFlight(model: DocumentContent | FlightDestination | FlightDelivery, signal: AbortSignal) {
  return renderToReadableStream(model, { signal, onError: () => 'waypoint-document' })
}

/** Keep state delivery alive through the last serialized loader field. Flight closes
 * content independently of the subscription that carries updates alongside it.
 */
function encodeDelivery(
  model: DocumentContent | FlightDestination,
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
  components?: ReturnType<typeof componentRequest>,
): Promise<Response | null> {
  // A matched destination always has at least one node in its ancestor chain.
  const first = document.routes[0]!

  let shell = first.present('module')
  while (shell.status === 'pending') {
    await document.waitForChange()
    shell = first.present('module')
  }

  lifetime.signal.throwIfAborted()
  if (shell.status === 'failed' && !first.owner.boundary) return null

  const { store } = document
  const state = store.getState()
  const client = views.get(first.file)

  const root = renderRouteChain(document, views)
  const model: FlightDestination = {
    root: components ? components.root(root) : root,
    route: state.waypoint,
    changes: changedSlices(document.initialState, state),
    modules: client ? [first.module.default, client.select, first.module.Error].filter(Boolean) : [],
  }

  const updates = new StateUpdates(state)
  updates.follow(store)

  const flight = encodeDelivery(model, updates, lifetime.signal, lifetime.finishSelections)

  return new Response(flight, { headers: { 'Content-Type': flightType, 'Cache-Control': 'no-store' } })
}

async function documentResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  renderHtml: RenderHtml,
  components?: ReturnType<typeof componentRequest>,
) {
  const { signal, onError } = lifetime
  const slots = new DocumentSlots(document.store, components?.render)
  const root = renderRouteChain(document, views, slots)
  const model = slots.content(components ? components.root(root) : root)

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

export function createFlightHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  views: ClientViews,
  createStore: StoreFactory,
  renderHtml: RenderHtml,
  componentModules: ComponentModules = new Map(),
) {
  const handle = createRequestHandler(routes, modules, createStore, async (document, lifetime, request) => {
    const navigation = request.headers.get('Accept') === flightType
    const components = componentModules.size
      ? componentRequest(document, request, componentModules, !navigation)
      : undefined

    if (navigation) return navigationResponse(document, views, lifetime, components)

    return documentResponse(document, views, lifetime, renderHtml, components)
  })

  return async (request: Request) => {
    const response = await handle(request)

    response.headers.append('Vary', 'Accept')

    return response
  }
}
