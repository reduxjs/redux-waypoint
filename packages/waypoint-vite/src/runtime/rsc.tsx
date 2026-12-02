import type {
  BoundModule,
  DocumentState,
  MatchedDocument,
  ModuleTable,
  RenderLifetime,
  RouteNode,
} from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type {
  ClientViews,
  FlightDocument,
  FlightDestination,
  FlightNavigation,
  FlightRecord,
  ServerPresentation,
  Slot,
  StoreFactory,
} from './model'

import { changedSlices } from '@reduxjs/waypoint/internal/hydration'
import { RouteLocationProvider } from '@reduxjs/waypoint/internal/navigation'
import { createRequestHandler, originalFields } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'
import { createElement, Suspense } from 'react'

import { flightType } from './model'
import { BoundaryView, PendingSlot, Presented, RouteSlot, RouteView } from './presentation'
import { NavigationFailure } from './selection-boundary'
import { StateUpdates } from './state-updates'

type RenderHtml = (
  flight: ReadableStream<Uint8Array>,
  presentation: ServerPresentation,
  lifetime: RenderLifetime,
) => Promise<ReadableStream<Uint8Array>>

function deferred<Value>() {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((yes) => {
    resolve = yes
  })
  return { promise, resolve }
}

type RoutePart = {
  render(): ReactNode
  result: ReturnType<typeof deferred<ReactNode>>
  delivery?: ReturnType<typeof deferred<void>>
}

/**
 * SSR is the renderer that knows whether an ordinary layout renders its children and when
 * a suspended component retries. A slot asks for its Flight result there, then replays the
 * same Flight promise during hydration. Reused modules still have one slot per position.
 */
class DocumentSlots implements ServerPresentation {
  readonly snapshot = deferred<DocumentState>()
  readonly updates = new StateUpdates()

  private finished = false
  private readonly nodes = new Map<number, Partial<Record<Slot, RoutePart>>>()

  constructor(private readonly getState: () => DocumentState) {}

  /** Publish loader changes in presentation order, even if an unrelated boundary is still pending. */
  private captureState() {
    const state = this.getState()
    this.snapshot.resolve(state)
    this.updates.capture(state)
  }

  create(id: number, kind: Slot, render: () => ReactNode) {
    const node = this.nodes.get(id) ?? {}
    const result = deferred<ReactNode>()
    node[kind] = { render, result }
    this.nodes.set(id, node)
    return <RouteSlot id={id} slot={kind} result={result.promise} />
  }

  reach(id: number, kind: Slot) {
    const part = this.nodes.get(id)?.[kind]
    if (!part || part.delivery) return

    if (kind === 'pending') {
      // Once data is ready its JSX can still be in transit. Let SSR try that JSX before
      // showing an enclosing fallback. Ordinary data or native component suspension can
      // still reach the nearest Pending. Matched routes form a single ancestor chain.
      for (const [child, node] of this.nodes) {
        if (child >= id && node.view?.delivery) throw node.view.delivery.promise
        if (child > id && node.pending?.delivery) throw node.pending.delivery.promise
      }
    }

    const content = part.render()
    this.captureState()
    part.delivery = deferred<void>()
    part.result.resolve(content)
  }

  delivered(id: number, kind: Slot) {
    const node = this.nodes.get(id)
    if (!node) return
    node[kind]?.delivery?.resolve()
    delete node[kind]
    if (!node.view && !node.pending) this.nodes.delete(id)
  }

  finish() {
    if (this.finished) return
    this.finished = true
    this.captureState()
    this.updates.close()

    // A layout or Error view can omit descendants. Settle even unvisited slots so
    // Flight can close and the request can release their pending selections.
    for (const node of this.nodes.values()) {
      for (const part of Object.values(node)) {
        part.result.resolve(null)
        part.delivery?.resolve()
      }
    }
    this.nodes.clear()
  }
}

/** Flight can suspend this server component independently inside a client layout's children.
 * Only React in the browser knows whether that layout will actually render the slot.
 */
function NavigationView({ render }: { render: () => ReactNode }) {
  return render()
}

function routeTree(
  { routes, store, params, waitForChange }: MatchedDocument,
  views: ClientViews,
  presentation?: DocumentSlots,
) {
  const entries = Object.entries(params)
  const records = new WeakMap<object, FlightRecord>()
  function encodeRecord(raw: Record<string, unknown>, fields: () => FlightRecord['entries']) {
    let encoded = records.get(raw)
    if (!encoded) {
      // Flight drops own __proto__ and undefined properties and rejects null prototypes.
      // Encode only the top-level keys explicitly. Values and their identity belong to Flight.
      encoded = { entries: fields(), nullPrototype: Object.getPrototypeOf(raw) === null }
      records.set(raw, encoded)
    }
    return encoded
  }

  function failure(id: number, file: string | undefined, component: BoundModule['Error']) {
    const snapshot = presentation ? store.getState() : undefined
    if (component && file !== undefined && views.has(file))
      return <BoundaryView id={id} component={component} snapshot={snapshot} params={entries} failed />

    const view = component ? (
      createElement(component, { params, error: { message: 'Unable to load this route.' } })
    ) : (
      <h1>Internal Server Error</h1>
    )
    return (
      <Presented id={id} slot="view" snapshot={snapshot}>
        {view}
      </Presented>
    )
  }

  return routes.reduceRight<ReactNode>((children, route, id) => {
    const client = views.get(route.file)
    const renderView = () => {
      const outcome = route.present(presentation ? 'region' : 'module')
      if (outcome.status === 'pending') throw waitForChange()
      if (outcome.status === 'failed') {
        const fallback = failure(id, route.owner.file, route.owner.component)
        return presentation || route.module.Error ? fallback : <NavigationFailure fallback={fallback} />
      }
      if (!client) {
        return (
          <Presented
            id={id}
            slot="view"
            snapshot={presentation ? store.getState() : undefined}
            ownsErrors={!!route.module.Error}
          >
            {createElement(route.module.default, { ...outcome.fields, params, children })}
          </Presented>
        )
      }
      const snapshot = presentation ? (route.module.select ? outcome.state : store.getState()) : undefined
      return (
        <RouteView
          id={id}
          component={route.module.default}
          select={client.select}
          file={route.file}
          Error={route.module.Error}
          data={encodeRecord(outcome.fields.data, () =>
            Reflect.ownKeys(outcome.fields.data).map((key) => [key, Reflect.get(outcome.fields.data, key)]),
          )}
          loaderData={encodeRecord(outcome.fields.loaderData, () => originalFields(outcome.record))}
          params={entries}
          snapshot={snapshot}
        >
          {children}
        </RouteView>
      )
    }
    let content = presentation ? (
      presentation.create(id, 'view', renderView)
    ) : (
      <RouteSlot id={id} slot="view">
        <NavigationView render={renderView} />
      </RouteSlot>
    )

    const Pending = route.module.Pending
    if (Pending) {
      const renderPending = () =>
        client ? (
          <BoundaryView id={id} component={Pending} snapshot={store.getState()} params={entries} failed={false} />
        ) : (
          <Presented id={id} slot="pending" snapshot={presentation ? store.getState() : undefined}>
            {createElement(Pending, { params })}
          </Presented>
        )

      // A navigation can carry an explicit Server Component's rendered fallback.
      // Client-capable fallbacks can run locally, including after the stream closes.
      const fallback =
        !presentation && !client ? (
          <NavigationView render={renderPending} />
        ) : (
          <PendingSlot
            initial={presentation?.create(id, 'pending', renderPending)}
            component={client ? Pending : undefined}
            params={entries}
          />
        )
      content = <Suspense fallback={fallback}>{content}</Suspense>
    }

    return (
      <RouteLocationProvider key={route.key} location={route.location}>
        {content}
      </RouteLocationProvider>
    )
  }, null)
}

function encodeFlight(model: unknown, signal: AbortSignal) {
  return renderToReadableStream(model, { signal, onError: () => 'waypoint-document' })
}

/** Wait for the outer route or a failure it can present. Descendants suspend where React reaches them. */
async function navigationResponse(
  document: MatchedDocument,
  views: ClientViews,
  lifetime: RenderLifetime,
): Promise<Response | null> {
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
    root: routeTree(document, views),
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

export function createFlightHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  views: ClientViews,
  createStore: StoreFactory,
  renderHtml: RenderHtml,
) {
  const handle = createRequestHandler(routes, modules, createStore, async (document, lifetime, request) => {
    if (request.headers.get('Accept') === flightType) return navigationResponse(document, views, lifetime)

    const presentation = new DocumentSlots(document.store.getState)
    const model: FlightDocument = {
      root: routeTree(document, views, presentation),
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
  })

  return async (request: Request) => {
    const response = await handle(request)
    response.headers.append('Vary', 'Accept')
    return response
  }
}
