import type { DocumentState, DocumentStore, SliceChanges } from './model'

import { changedSlices, finishDelivery, restoreSlices } from '@reduxjs/waypoint/internal/hydration'

/**
 * A finite Flight sequence of net reducer changes. Its owner decides when to sample
 * the request store and closes the sequence when its rendering work ends.
 */
export class StateUpdates {
  private unsubscribe: (() => void) | undefined
  private controller: ReadableStreamDefaultController<SliceChanges> | undefined

  readonly stream = new ReadableStream<SliceChanges>({
    start: (controller) => {
      this.controller = controller
    },
    cancel: () => {
      this.stopFollowing()
      this.controller = undefined
    },
  })

  constructor(private previous?: DocumentState) {}

  /** Send the slices that changed since the previous sample. Without one, this sample becomes the baseline. */
  capture(state: DocumentState) {
    if (!this.controller) return

    const previous = this.previous
    this.previous = state
    if (!previous || previous === state) return

    const changes = changedSlices(previous, state)
    if (Object.keys(changes).length) this.controller.enqueue(changes)
  }

  /** Sample after every dispatch until the sequence closes. */
  follow(store: DocumentStore) {
    if (!this.controller) return

    this.unsubscribe ??= store.subscribe(() => this.capture(store.getState()))
  }

  /** Stop sampling and end the update sequence. */
  close() {
    this.stopFollowing()

    this.controller?.close()
    this.controller = undefined
  }

  /** Stop sampling after each dispatch. */
  private stopFollowing() {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }
}

/**
 * Apply streamed server changes while the delivery remains the store's current one. Aborting
 * cancels the reader, which settles an outstanding read even if the producer never sends another frame.
 */
export async function receiveStateUpdates(
  store: DocumentStore,
  updates: ReadableStream<SliceChanges>,
  deliveryId: string,
  signal?: AbortSignal,
) {
  const reader = updates.getReader()

  /** Whether this delivery is still the store's current one. */
  const ownsDelivery = () => store.getState().waypoint.delivery?.id === deliveryId
  /** Whether the store still owns this delivery and the signal has not aborted. */
  const isCurrent = () => ownsDelivery() && !signal?.aborted
  /** Cancel the update stream's reader, ignoring any cancellation error. */
  const cancelReader = () => {
    void reader.cancel(signal?.reason).catch(() => {})
  }

  signal?.addEventListener('abort', cancelReader, { once: true })

  try {
    while (isCurrent()) {
      const frame = await reader.read()
      if (frame.done) break

      if (isCurrent()) store.dispatch(restoreSlices(deliveryId, frame.value))
    }
  } catch (error) {
    if (isCurrent()) throw error
  } finally {
    signal?.removeEventListener('abort', cancelReader)
    cancelReader()
    reader.releaseLock()

    if (ownsDelivery()) store.dispatch(finishDelivery(deliveryId))
  }
}
