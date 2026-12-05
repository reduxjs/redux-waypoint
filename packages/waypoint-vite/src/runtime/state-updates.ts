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

  private previous?: DocumentState

  /** Remember the first snapshot. For later snapshots, send only the slices whose values changed. */
  capture(state: DocumentState) {
    if (!this.controller) return

    const previous = this.previous
    this.previous = state
    if (!previous || previous === state) return

    const changes = changedSlices(previous, state)
    if (Object.keys(changes).length) this.controller.enqueue(changes)
  }

  /** Check for changed slices after each dispatch until the stream closes. */
  follow(store: DocumentStore) {
    if (!this.controller || this.unsubscribe) return

    this.previous = store.getState()
    this.unsubscribe = store.subscribe(() => this.capture(store.getState()))
  }

  close() {
    this.stopFollowing()

    this.controller?.close()
    this.controller = undefined
  }

  private stopFollowing() {
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }
}

/**
 * Apply server updates only while this delivery is current. Cancel the reader on abort so a pending read can
 * finish even if the server never sends another update.
 */
export async function receiveStateUpdates(
  store: DocumentStore,
  updates: ReadableStream<SliceChanges>,
  deliveryId: string,
  signal?: AbortSignal,
) {
  const reader = updates.getReader()

  const ownsDelivery = () => store.getState().waypoint.delivery?.id === deliveryId
  const isCurrent = () => ownsDelivery() && !signal?.aborted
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
