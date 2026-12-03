import type { DocumentReader } from '@reduxjs/waypoint/internal/selection'

import type { DocumentStore, FlightDocument, FlightRecord, ServerPresentation, StoreFactory } from './model'

import { startDelivery } from '@reduxjs/waypoint/internal/hydration'
import { createDocumentReader } from '@reduxjs/waypoint/internal/selection'

import { createFlightRecordDecoder } from './model'
import { receiveStateUpdates } from './state-updates'

export interface DocumentContextValue {
  reader: DocumentReader
  store: Promise<DocumentStore>
  decodeRecord(encoded: FlightRecord): Record<string, unknown>
  presentation?: ServerPresentation | undefined
}

export function inlineFlightInput(source: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const input = new TransformStream<Uint8Array, Uint8Array>()

  // Inline scripts continue pushing bytes until the browser finishes parsing the original HTML.
  // Retire the decoder separately and drain those late bytes without retaining the old model.
  void source
    .pipeTo(input.writable, { signal, preventCancel: true })
    .catch(() => source.pipeTo(new WritableStream()).catch(() => {}))

  return input.readable
}

/** The store is allocated once, after the first route (or its fallback) becomes presentable.
 * RouteSlot can therefore make progress while the first server snapshot is still pending.
 */
export function createDocumentContext(
  createStore: StoreFactory,
  { snapshot, updates }: FlightDocument,
  onError: (error: unknown) => void,
  signal: AbortSignal,
  presentation?: ServerPresentation,
): DocumentContextValue {
  // Initial Redux dispatches belong to the document, outside React's render phase.
  const store = Promise.resolve(snapshot).then((initial) => {
    signal.throwIfAborted()

    const restored = createStore(initial.waypoint, initial)
    // A store has a single initial document. SSR and hydration must agree on its state.
    const delivery = startDelivery(initial.waypoint, {}, 'document')
    restored.dispatch(delivery)

    void receiveStateUpdates(restored, updates, delivery.meta, signal).catch(onError)
    return restored
  })

  void store.catch(onError)

  return {
    reader: createDocumentReader(),
    presentation,
    store,
    decodeRecord: createFlightRecordDecoder(),
  }
}
