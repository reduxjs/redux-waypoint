import type { DocumentAttributes } from '@reduxjs/waypoint'
import type { DeliveryAction } from '@reduxjs/waypoint/internal/hydration'

import type { Delivery, DeliveryContent } from './delivery'
import type {
  ComponentLoads,
  DocumentStore,
  FlightDocument,
  LoadedComponent,
  ServerSlots,
  StoreFactory,
} from './flight-model'

import { deliverChanges, deliveryIdOf, startDelivery } from '@reduxjs/waypoint/internal/hydration'

import { readDeliveryContent } from './delivery'
import { readStateUpdates } from './state-updates'

/** SSR can request slots before the first presentable view supplies the store's initial snapshot. */
interface ServerDocumentContext {
  mode: 'document'
  attributes: DocumentAttributes | undefined
  store: Promise<DocumentStore>
  slots: ServerSlots
  delivery: DeliveryContent
}

/** Discovery renders against the live request store and reports the components the tree reaches. */
interface DiscoveryContext {
  mode: 'discovery'
  store: DocumentStore
  reachComponent: ServerSlots['reachComponent']
  delivery: DeliveryContent
}

export interface BrowserDocumentContext {
  mode: 'browser'
  attributes: DocumentAttributes | undefined
  store: DocumentStore
  /** Navigation replaces this identity. A refresh keeps it so mounted views can retain their selections. */
  pageIdentity: object
  delivery: DeliveryContent & {
    /** A component response can supply its own update stream within the page's tree. */
    updates: LoadedComponent['updates']
    /** Independent component requests end with the delivery that started them. */
    components: ComponentLoads
  }
  showComponent(file: string, caller: string): () => void
}

export type DocumentContextValue = ServerDocumentContext | DiscoveryContext | BrowserDocumentContext

/** Retire the initial delivery's decoder even if the browser is still receiving inline scripts for the document. */
export function inlineFlightInput(source: ReadableStream<Uint8Array>, deliverySignal: AbortSignal) {
  const input = new TransformStream<Uint8Array, Uint8Array>()

  // Inline scripts continue pushing bytes until the browser finishes parsing the original HTML.
  // Retire the decoder separately and drain those late bytes without retaining the old model.
  void source
    .pipeTo(input.writable, { signal: deliverySignal, preventCancel: true })
    .catch(() => source.pipeTo(new WritableStream()).catch(() => {}))

  return input.readable
}

/**
 * The store is allocated once, after the first route (or its fallback) becomes presentable.
 * RouteSlot can therefore make progress while the first server snapshot is still pending.
 */
export function receiveDocument(
  model: FlightDocument,
  {
    mode,
    createStore,
    signal,
    onError,
  }: {
    mode: 'document' | 'browser'
    createStore: StoreFactory
    signal: AbortSignal
    onError(error: unknown): void
  },
) {
  const updates = readStateUpdates(model.updates, signal)
  const delivery: Delivery = { ...readDeliveryContent(model, { signal, onError }), updates }

  // Initial Redux dispatches belong to the document, outside React's render phase.
  const store = Promise.resolve(model.snapshot).then(({ state: initialState, queries }) => {
    signal.throwIfAborted()

    const restored = createStore(initialState.waypoint, initialState)

    // A store has a single initial document. SSR and hydration must agree on its application slices. SSR renders
    // query entries from each view's snapshot, so only the browser delivers them through RTK Query.
    const deliver =
      mode === 'document'
        ? (action: DeliveryAction) => restored.dispatch(action)
        : (action: DeliveryAction) => deliverChanges(restored, action)

    const route = initialState.waypoint
    const initial = startDelivery(route, { slices: {}, ...(queries && { queries }) }, 'document', route.serverSlices)
    deliver(initial)

    // Unlike a navigation, a document doesn't reload when its update stream fails, since the server may fail the same
    // way again. Views waiting for the missing frames keep their server HTML or show the nearest Suspense fallback.
    void updates.attach(restored, deliveryIdOf(initial), deliver, onError)
    return restored
  })

  void store.catch(onError)

  return { store, delivery }
}
