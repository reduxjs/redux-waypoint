import type { DocumentState, DocumentStore } from './model'

import { changedSlices, finishDelivery, restoreSlices } from '@reduxjs/waypoint/internal/hydration'

/** A finite Flight sequence of net reducer changes. Its owner decides when to sample
 * the request store and closes the sequence when its rendering work ends.
 */
export class StateUpdates {
  private unsubscribe: (() => void) | undefined
  private controller: ReadableStreamDefaultController<Record<string, unknown>> | undefined

  readonly stream = new ReadableStream<Record<string, unknown>>({
    start: (controller) => {
      this.controller = controller
    },
    cancel: () => {
      this.unsubscribe?.()
      this.unsubscribe = undefined
      this.controller = undefined
    },
  })

  constructor(private previous?: DocumentState) {}

  capture(state: DocumentState) {
    if (!this.controller) return
    const previous = this.previous

    this.previous = state
    if (!previous || previous === state) return

    const changes = changedSlices(previous, state)
    if (Object.keys(changes).length) this.controller.enqueue(changes)
  }

  follow(store: DocumentStore) {
    if (this.controller) this.unsubscribe ??= store.subscribe(() => this.capture(store.getState()))
  }

  close() {
    this.unsubscribe?.()
    this.unsubscribe = undefined

    this.controller?.close()
    this.controller = undefined
  }
}

/** Retiring a reader settles an outstanding read even if its producer never sends another frame. */
export async function receiveStateUpdates(
  store: DocumentStore,
  updates: ReadableStream<Record<string, unknown>>,
  id: string,
  signal?: AbortSignal,
) {
  const reader = updates.getReader()
  const current = () => store.getState().waypoint.delivery?.id === id && !signal?.aborted
  const cancel = () => {
    void reader.cancel(signal?.reason).catch(() => {})
  }
  signal?.addEventListener('abort', cancel, { once: true })

  try {
    while (current()) {
      const frame = await reader.read()
      if (frame.done) break

      if (current()) store.dispatch(restoreSlices(id, frame.value))
    }
  } catch (error) {
    if (current()) throw error
  } finally {
    signal?.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()

    if (store.getState().waypoint.delivery?.id === id) store.dispatch(finishDelivery(id))
  }
}
