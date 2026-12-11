import type { SelectionReader } from '@reduxjs/waypoint/internal/selection'

import type { DocumentContent } from './flight-model'
import type { ReceivedUpdates } from './state-updates'

import { createSelectionReader } from '@reduxjs/waypoint/internal/selection'

import { readComponentFrames } from './component-frames'
import { createFlightRecordDecoder } from './flight-model'

/** A decoded page tree. Its selections, decoded records and component frames belong to this render alone. */
export interface DeliveryContent {
  root: DocumentContent['root']
  signal: AbortSignal
  reader: SelectionReader
  decodeRecord: ReturnType<typeof createFlightRecordDecoder>
  frames: ReturnType<typeof readComponentFrames> | undefined
}

/**
 * The initial document, each navigation and each refresh deliver a new tree and update stream.
 * A refresh replaces these resources while keeping the committed page identity and document store.
 */
export interface Delivery extends DeliveryContent {
  updates: ReceivedUpdates
}

/** Discovery reads the same tree and frames, using its request store directly for state updates. */
export function readDeliveryContent(
  { root, components }: Pick<DocumentContent, 'root' | 'components'>,
  { signal, onError, onRead }: { signal: AbortSignal; onError(error: unknown): void; onRead?(key: string): void },
): DeliveryContent {
  return {
    root,
    signal,
    reader: createSelectionReader(),
    decodeRecord: createFlightRecordDecoder(),
    frames: components && readComponentFrames(components, signal, onError, onRead),
  }
}
