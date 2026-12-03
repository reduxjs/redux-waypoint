import type { DocumentState } from './model'

import { changedSlices } from '@reduxjs/waypoint/internal/hydration'

/** A finite Flight sequence of net reducer changes. Its owner decides when to sample
 * the request store and closes the sequence when its rendering work ends.
 */
export class StateUpdates {
  private controller!: ReadableStreamDefaultController<Record<string, unknown>>
  readonly values = new ReadableStream<Record<string, unknown>>({
    start: (controller) => {
      this.controller = controller
    },
  }).values({ preventCancel: true })

  constructor(private previous?: DocumentState) {}

  capture(state: DocumentState) {
    const previous = this.previous

    this.previous = state
    if (!previous || previous === state) return

    const changes = changedSlices(previous, state)
    if (Object.keys(changes).length) this.controller.enqueue(changes)
  }

  close() {
    this.controller.close()
  }
}
