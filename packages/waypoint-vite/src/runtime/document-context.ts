import type { DocumentAttributes } from '@reduxjs/waypoint'
import type { DeliveryAction } from '@reduxjs/waypoint/internal/hydration'
import type { DocumentReader } from '@reduxjs/waypoint/internal/selection'

import type { ComponentLoads, DocumentStore, FlightDocument, FlightRecord, ServerSlots, StoreFactory } from './model'
import type { ReceivedUpdates } from './state-updates'

import { deliverChanges, startDelivery } from '@reduxjs/waypoint/internal/hydration'
import { createDocumentReader } from '@reduxjs/waypoint/internal/selection'

import { readComponentFrames } from './component-frames'
import { createFlightRecordDecoder } from './model'
import { readStateUpdates } from './state-updates'

export interface DocumentContextValue {
  attributes?: DocumentAttributes | undefined
  /** Shared only across refreshes of the same committed page. */
  pageIdentity?: object | undefined
  discoveringComponents?: true
  readComponent?: ReturnType<typeof readComponentFrames>['read'] | undefined
  reachComponent?: ServerSlots['reachComponent'] | undefined
  /** The browser loads the components that this delivery's server render didn't reach. */
  components?: ComponentLoads | undefined
  /** Count a loadable component as shown, so a refresh renders it too. Returns the call that stops counting it. */
  showComponent?: ((file: string, caller: string) => () => void) | undefined
  reader: DocumentReader
  store: Promise<DocumentStore>
  /** Presented views wait for the update frames that preceded them. SSR renders from snapshots and never waits. */
  updates?: Pick<ReceivedUpdates, 'reached'> | undefined
  decodeRecord(encoded: FlightRecord): Record<string, unknown>
  slots?: ServerSlots | undefined
}

/**
 * Stop decoding Flight when navigation leaves the document. The browser can still receive inline scripts from
 * the original HTML response.
 */
export function inlineFlightInput(source: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const input = new TransformStream<Uint8Array, Uint8Array>()

  // Inline scripts continue pushing bytes until the browser finishes parsing the original HTML.
  // Retire the decoder separately and drain those late bytes without retaining the old model.
  void source
    .pipeTo(input.writable, { signal, preventCancel: true })
    .catch(() => source.pipeTo(new WritableStream()).catch(() => {}))

  return input.readable
}

/**
 * The store is allocated once, after the first route (or its fallback) becomes presentable.
 * RouteSlot can therefore make progress while the first server snapshot is still pending.
 */
export function createDocumentContext(
  createStore: StoreFactory,
  { snapshot, updates, components, attributes }: FlightDocument,
  onError: (error: unknown) => void,
  signal: AbortSignal,
  slots?: ServerSlots,
): DocumentContextValue {
  const received = readStateUpdates(updates, signal)

  // Initial Redux dispatches belong to the document, outside React's render phase.
  const store = Promise.resolve(snapshot).then(({ state: initialState, queries }) => {
    signal.throwIfAborted()

    const restored = createStore(initialState.waypoint, initialState)

    // A store has a single initial document. SSR and hydration must agree on its application slices. SSR renders
    // query entries from each view's snapshot, so only the browser delivers them through RTK Query.
    const deliver = slots
      ? (action: DeliveryAction) => restored.dispatch(action)
      : (action: DeliveryAction) => deliverChanges(restored, action)

    const route = initialState.waypoint
    const delivery = startDelivery(route, { slices: {}, ...(queries && { queries }) }, 'document', route.serverSlices)
    deliver(delivery)

    // Unlike a navigation, a document doesn't reload when its update stream fails, since the server may fail the same
    // way again. Views waiting for the missing frames keep their server HTML or show the nearest Suspense fallback.
    void received.attach(restored, delivery.meta, deliver, onError)
    return restored
  })

  void store.catch(onError)

  return {
    attributes,
    reader: createDocumentReader(),
    readComponent: components && readComponentFrames(components, signal, onError).read,
    reachComponent: slots?.reachComponent,
    slots,
    store,
    updates: slots ? undefined : received,
    decodeRecord: createFlightRecordDecoder(),
  }
}
