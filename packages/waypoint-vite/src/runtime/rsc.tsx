import type {
  BoundModule,
  DocumentState,
  MatchedDocument,
  ModuleTable,
  RenderLifetime,
  RouteNode,
} from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ClientViews, FlightDocument, FlightRecord, ServerPresentation, Slot, StoreFactory } from './model'

import { createRequestHandler, originalFields } from '@reduxjs/waypoint/internal/server'
import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'
import { createElement, Suspense } from 'react'

import { BoundaryView, DocumentPending, PendingSlot, Presented, RouteSlot, RouteView } from './presentation'
import { SelectionErrorBoundary } from './selection-boundary'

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
  private previousState?: Record<string, unknown>
  private controller!: ReadableStreamDefaultController<Record<string, unknown>>

  // SSR closes the stream at the last presentation, including when Flight abandons the iterator.
  readonly updates = new ReadableStream<Record<string, unknown>>({
    start: (controller) => {
      this.controller = controller
    },
  }).values({ preventCancel: true })

  private finished = false
  private readonly nodes = new Map<number, Partial<Record<Slot, RoutePart>>>()

  constructor(
    private readonly getState: () => DocumentState,
    readonly waitForChange: () => Promise<void>,
  ) {}

  /** Publish loader changes in presentation order, even if an unrelated boundary is still pending. */
  private captureState() {
    const state = this.getState()
    const previous = this.previousState
    this.previousState = state

    if (!previous) {
      this.snapshot.resolve(state)
    } else if (previous !== state) {
      const changes = Object.entries(state).filter(([key, value]) => !Object.is(previous[key], value))
      if (changes.length) this.controller.enqueue(Object.fromEntries(changes))
    }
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
    this.controller.close()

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

function flightDocument({ routes, store, params, waitForChange }: MatchedDocument, views: ClientViews) {
  const entries = Object.entries(params)
  const presentation = new DocumentSlots(store.getState, waitForChange)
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
    const snapshot = store.getState()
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

  const content = routes.reduceRight<ReactNode>((children, route, id) => {
    const client = views.get(route.file)
    const view = presentation.create(id, 'view', () => {
      const outcome = route.present()
      if (outcome.status === 'pending') throw waitForChange()
      if (outcome.status === 'failed') return failure(id, route.owner.file, route.owner.component)
      if (!client) {
        return (
          <Presented id={id} slot="view" snapshot={store.getState()}>
            {createElement(route.module.default, { ...outcome.fields, params, children })}
          </Presented>
        )
      }
      const snapshot = route.module.select ? outcome.state : store.getState()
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
    })

    const Pending = route.module.Pending
    if (!Pending) return view
    const fallback = presentation.create(id, 'pending', () =>
      !client ? (
        <Presented id={id} slot="pending" snapshot={store.getState()}>
          {createElement(Pending, { params })}
        </Presented>
      ) : (
        <BoundaryView id={id} component={Pending} snapshot={store.getState()} params={entries} failed={false} />
      ),
    )
    const pending = <PendingSlot initial={fallback} component={client ? Pending : undefined} params={entries} />
    return <Suspense fallback={pending}>{view}</Suspense>
  }, null)
  const model: FlightDocument = {
    root: (
      <html>
        <head>
          <meta charSet="utf-8" />
        </head>
        <body>
          <SelectionErrorBoundary fallback={<h1>Internal Server Error</h1>}>
            <Suspense fallback={<DocumentPending />}>{content}</Suspense>
          </SelectionErrorBoundary>
        </body>
      </html>
    ),
    snapshot: presentation.snapshot.promise,
    updates: presentation.updates,
  }
  return { model, presentation }
}

export function createFlightHandler(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  views: ClientViews,
  createStore: StoreFactory,
  renderHtml: RenderHtml,
) {
  return createRequestHandler(routes, modules, createStore, async (document, lifetime) => {
    const { model, presentation } = flightDocument(document, views)
    const flight = renderToReadableStream(model, {
      signal: lifetime.signal,
      // An unused loaderData field can reject without failing selection. React DOM reports
      // consumed render failures; every rejection crossing the wire gets a public digest.
      onError: () => 'waypoint-document',
    })
    try {
      return await renderHtml(flight, presentation, lifetime)
    } catch (error) {
      presentation.finish()
      throw error
    }
  })
}
