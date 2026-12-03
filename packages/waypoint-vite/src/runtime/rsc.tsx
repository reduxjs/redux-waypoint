import type { MatchedDocument, ModuleTable, RenderLifetime, RouteNode } from '@reduxjs/waypoint/internal/server'

import type {
  ClientViews,
  FlightDestination,
  FlightDocument,
  FlightNavigation,
  ServerPresentation,
  StoreFactory,
} from './model'

import { changedSlices } from '@reduxjs/waypoint/internal/hydration'
import { createRequestHandler } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'

import { DocumentSlots } from './document-slots'
import { flightType } from './model'
import { renderRouteChain } from './route-content'
import { StateUpdates } from './state-updates'

type RenderHtml = (
  flight: ReadableStream<Uint8Array>,
  presentation: ServerPresentation,
  lifetime: RenderLifetime,
) => Promise<ReadableStream<Uint8Array>>

function encodeFlight(model: FlightDocument | FlightDestination | FlightNavigation, signal: AbortSignal) {
  return renderToReadableStream(model, { signal, onError: () => 'waypoint-document' })
}

/** Wait for the outer route or a failure it can present. Descendants suspend where React reaches them. */
async function navigationResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
): Promise<Response | null> {
  // A matched destination always has at least one node in its ancestor chain.
  const first = document.routes[0]!

  let shell = first.present('module')
  while (shell.status === 'pending') {
    await document.waitForChange()
    shell = first.present('module')
  }

  lifetime.signal.throwIfAborted()
  if (shell.status === 'failed' && !first.owner.component) return null

  const { store } = document
  const state = store.getState()
  const client = views.get(first.file)

  const model: FlightDestination = {
    root: renderRouteChain(document, views),
    route: state.waypoint,
    changes: changedSlices(document.initialState, state),
    modules: client ? [first.module.default, client.select, first.module.Error].filter(Boolean) : [],
  }

  const updates = new StateUpdates(state)
  let finished = false

  const unsubscribe = store.subscribe(() => {
    if (!finished) updates.capture(store.getState())
  })

  function finish() {
    if (finished) return
    finished = true

    lifetime.signal.removeEventListener('abort', finish)
    unsubscribe()
    updates.close()
    lifetime.finish()
  }

  // Flight alone knows when all serialized content has settled, including nested
  // Promises. Carry that byte stream beside the state updates. The content can
  // finish independently and close the updates without waiting on its own subscriber.
  lifetime.signal.addEventListener('abort', finish, { once: true })

  try {
    const content = new TransformStream<Uint8Array, Uint8Array>()
    void encodeFlight(model, lifetime.signal).pipeTo(content.writable, { signal: lifetime.signal }).then(finish, finish)
    const streams: FlightNavigation = { content: content.readable, updates: updates.values }

    return new Response(encodeFlight(streams, lifetime.signal), {
      headers: { 'Content-Type': flightType, 'Cache-Control': 'no-store' },
    })
  } catch (error) {
    finish()
    throw error
  }
}

async function documentResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
  renderHtml: RenderHtml,
) {
  const presentation = new DocumentSlots(document.store.getState)

  const model: FlightDocument = {
    root: renderRouteChain(document, views, presentation),
    snapshot: presentation.snapshot.promise,
    updates: presentation.updates.values,
  }

  try {
    const body = await Promise.race([
      renderHtml(encodeFlight(model, lifetime.signal), presentation, lifetime),
      document.rootFailure,
    ])

    if (!body) return null

    return new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  } catch (error) {
    presentation.finish()
    throw error
  }
}

export function createFlightHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  views: ClientViews,
  createStore: StoreFactory,
  renderHtml: RenderHtml,
) {
  const handle = createRequestHandler(routes, modules, createStore, async (document, lifetime, request) => {
    if (request.headers.get('Accept') === flightType) return navigationResponse(document, views, lifetime)

    return documentResponse(document, views, lifetime, renderHtml)
  })

  return async (request: Request) => {
    const response = await handle(request)

    response.headers.append('Vary', 'Accept')

    return response
  }
}
