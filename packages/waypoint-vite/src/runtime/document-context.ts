import type { DocumentReader } from '@reduxjs/waypoint/internal/selection'

import type { DocumentStore, FlightDocument, FlightRecord, ServerPresentation, StoreFactory } from './model'

import { receiveStateUpdates, startDelivery } from '@reduxjs/waypoint/internal/hydration'
import { createDocumentReader } from '@reduxjs/waypoint/internal/selection'

import { createFlightRecordDecoder } from './model'

export interface DocumentContextValue {
  reader: DocumentReader
  store: Promise<DocumentStore>
  decodeRecord(encoded: FlightRecord): Record<string, unknown>
  presentation?: ServerPresentation | undefined
}

/** The store is allocated once, after the first route (or its fallback) becomes presentable.
 * RouteSlot can therefore make progress while the first server snapshot is still pending.
 */
export function createDocumentContext(
  createStore: StoreFactory,
  { snapshot, updates }: FlightDocument,
  onError: (error: unknown) => void,
  presentation?: ServerPresentation,
): DocumentContextValue {
  // Initial Redux dispatches belong to the document, outside React's render phase.
  const store = Promise.resolve(snapshot).then((initial) => {
    const restored = createStore(initial.waypoint, initial)
    // A store has a single initial document. SSR and hydration must agree on its state.
    const delivery = startDelivery(initial.waypoint, {}, 'document')
    restored.dispatch(delivery)
    void receiveStateUpdates(restored, updates, delivery.meta).catch(onError)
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
