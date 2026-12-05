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

  constructor(private readonly store: DocumentStore) {}

  /** Remember the first snapshot. For later snapshots, send only the slices whose values changed. */
  capture(state = this.store.getState()) {
    if (!this.controller) return

    const previous = this.previous
    this.previous = state
    if (!previous || previous === state) return

    const changes = changedSlices(previous, state)
    if (Object.keys(changes).length) this.controller.enqueue(changes)
  }

  /** Check for changed slices whenever the store notifies subscribers, until the stream closes. */
  follow() {
    if (!this.controller || this.unsubscribe) return

    this.previous = this.store.getState()
    this.unsubscribe = this.store.subscribe(() => this.capture())
  }

  /**
   * Sample the store once more so changes since the last sample are not lost. The owner may never follow the store,
   * and RTK delays subscriber notifications for auto-batched actions, including RTK Query results.
   */
  close() {
    this.stopFollowing()
    this.capture()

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
