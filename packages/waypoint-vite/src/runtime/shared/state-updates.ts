import type { Deferred } from './deferred'
import type { DocumentState, DocumentStore, StateChanges } from './flight-model'

import { deliverQueries, finishDelivery, updateDelivery, stateChanges } from '@reduxjs/waypoint/internal/hydration'

import { deferred } from './deferred'

/**
 * A finite Flight sequence of net reducer changes. Its owner decides when to sample
 * the request store and closes the sequence when its rendering work ends. A component response sends only RTK Query
 * entries, and reports the whole slices it leaves out to `dropSlices`.
 */
export class StateUpdates {
  private unsubscribe: (() => void) | undefined
  private controller: ReadableStreamDefaultController<StateChanges> | undefined

  readonly stream = new ReadableStream<StateChanges>({
    start: (controller) => {
      this.controller = controller
    },
    cancel: () => {
      this.stopFollowing()
      this.controller = undefined
    },
  })

  private previous?: DocumentState
  private position = 0

  constructor(
    private readonly store: DocumentStore,
    private readonly dropSlices?: (keys: readonly string[]) => void,
  ) {}

  /** Remember the first snapshot. For later snapshots, send the slices and settled cache entries that changed. */
  capture(state = this.store.getState()) {
    if (!this.controller) return

    const previous = this.previous
    this.previous = state
    if (!previous || previous === state) return

    let changes = stateChanges(previous, state)
    if (this.dropSlices) {
      const dropped = Object.keys(changes.slices)
      if (dropped.length) this.dropSlices(dropped)

      changes = changes.queries ? { slices: {}, queries: changes.queries } : { slices: {} }
    }

    if (!Object.keys(changes.slices).length && !changes.queries) return

    this.controller.enqueue(changes)
    this.position++
  }

  /**
   * Send the changes made so far and return how many frames precede this point. The browser renders a view stamped
   * with this count only after applying that many frames. Before the first snapshot there is nothing to send: the
   * document snapshot or refresh checkpoint taken later covers that state.
   */
  mark() {
    if (this.previous) this.capture()

    return this.position
  }

  /** Check for changes whenever the store notifies subscribers, until the stream closes. */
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

/** Apply one update frame. The browser delivers RTK Query results through their APIs, while SSR only dispatches. */
export type DeliverUpdate = (update: ReturnType<typeof updateDelivery>) => void

export interface ReceivedUpdates {
  /**
   * Deliver buffered frames immediately and later frames as they arrive, while the store owns the delivery. Later
   * calls return the first call's promise, so a commit that fails after attaching cannot apply a frame twice. The
   * promise settles once reading stops. If the current delivery fails, call `recover` once with the error. That
   * includes a stream that ends without a frame that a view waits for, or that a view asks for later.
   */
  attach(
    store: DocumentStore,
    deliveryId: string,
    deliver: DeliverUpdate,
    recover: (error: unknown) => void,
  ): Promise<void>

  /**
   * Like `attach`, for a component response, which adds RTK Query results to the page that is shown. Its frames apply
   * until the signal aborts, and it starts and finishes no route delivery. `response` is this response's place among
   * the delivery's component requests.
   */
  attachQueries(store: DocumentStore, response: number, recover: (error: unknown) => void): Promise<void>

  /**
   * Wait until the first `position` frames have reached this browser, whether or not a store has applied them. Also
   * settle once reading stops without them. The delivery reports what went missing as `attach` and `reached` describe.
   */
  arrived(position: number): Promise<void>

  /**
   * Wait until the store has applied the first `position` frames. Return `undefined` once it has, or once the delivery
   * retires. Otherwise return the same promise for every call with this position, so React can suspend on it. If the
   * delivery fails, that promise never settles: the view must not render without the frames sent before it, and the
   * delivery's owner recovers. Asking a complete delivery for a frame it never sent fails it.
   */
  reached(position: number): Promise<void> | undefined
}

const missingFrames = 'The update stream ended before the frames a view needs.'

/**
 * Read a delivery's update frames from the moment its response is decoded. Frames wait in a buffer until the
 * delivery attaches a store, so a navigation can apply them before its first render.
 */
export function readStateUpdates(stream: ReadableStream<StateChanges>, signal?: AbortSignal): ReceivedUpdates {
  const reader = stream.getReader()
  const buffered: StateChanges[] = []
  let receive = (frame: StateChanges) => {
    buffered.push(frame)
  }

  let received = 0
  let applied = 0
  let status: 'reading' | 'complete' | 'failed' | 'retired' = 'reading'
  const waiting = new Map<number, Deferred<void>>()

  let stoppedReading = false
  const arriving = new Map<number, Deferred<void>>()

  function releaseArrivals() {
    for (const [position, { resolve }] of arriving) {
      if (!stoppedReading && position > received) continue

      arriving.delete(position)
      resolve()
    }
  }

  function release() {
    for (const [position, { resolve }] of waiting) {
      if (status !== 'retired' && position > applied) continue

      waiting.delete(position)
      resolve()
    }
  }

  // Canceling also settles a pending read, even if the server never sends another update.
  const cancel = () => {
    void reader.cancel(signal?.reason).catch(() => {})
  }

  async function read() {
    signal?.addEventListener('abort', cancel, { once: true })

    try {
      while (!signal?.aborted) {
        const frame = await reader.read()
        if (frame.done) return

        receive(frame.value)
        received++
        releaseArrivals()
      }
    } finally {
      stoppedReading = true
      releaseArrivals()

      signal?.removeEventListener('abort', cancel)
      cancel()
      reader.releaseLock()
    }
  }

  const reading = read()
  // A read error waits for attach, which reports it only while the delivery is current.
  void reading.catch(() => {})

  /** A page accepts frames while its delivery ID is current. Component requests apply individual query entries. */
  type UpdateTarget = { acceptsUpdates(): boolean; deliver(frame: StateChanges): void; finish(): void }

  async function apply({ acceptsUpdates, deliver, finish }: UpdateTarget) {
    const isCurrent = () => acceptsUpdates() && !signal?.aborted

    // Later frames skip the buffer. A frame for a replaced or aborted delivery stops reading.
    receive = (frame) => {
      if (!isCurrent()) {
        cancel()
        return
      }

      deliver(frame)
      applied++
      release()
    }

    try {
      for (const frame of buffered.splice(0)) receive(frame)
      if (isCurrent()) await reading

      // The server sends every frame before it closes the stream, so a view still waiting means frames went missing.
      if (isCurrent() && waiting.size) throw new Error(missingFrames)
    } catch (error) {
      if (isCurrent()) {
        status = 'failed'
        throw error
      }
    } finally {
      cancel()

      // Decide this before finish() clears the active delivery ID. A retired delivery's views are
      // leaving, so they render with the state they have. A failed delivery's views keep waiting.
      if (!isCurrent()) status = 'retired'
      release()

      finish()
    }

    if (status === 'reading') status = 'complete'
  }

  let attached: Promise<void> | undefined
  let recoverDelivery: ((error: unknown) => void) | undefined

  function attachTarget(target: UpdateTarget, recover: (error: unknown) => void) {
    if (!attached) {
      recoverDelivery = recover
      attached = apply(target).catch(recover)
    }

    return attached
  }

  return {
    attach(store, deliveryId, deliver, recover) {
      const isCurrentDelivery = () => store.getState().waypoint.delivery?.id === deliveryId

      return attachTarget(
        {
          acceptsUpdates: isCurrentDelivery,
          deliver: (frame) => deliver(updateDelivery(deliveryId, frame)),
          finish: () => {
            if (isCurrentDelivery()) store.dispatch(finishDelivery(deliveryId))
          },
        },
        recover,
      )
    },

    attachQueries(store, response, recover) {
      return attachTarget(
        { acceptsUpdates: () => true, deliver: (frame) => deliverQueries(store, frame.queries, response), finish() {} },
        recover,
      )
    },

    arrived(position) {
      if (stoppedReading || received >= position) return Promise.resolve()

      let pending = arriving.get(position)
      if (!pending) arriving.set(position, (pending = deferred<void>()))

      return pending.promise
    },

    reached(position) {
      if (status === 'retired' || applied >= position) return undefined
      // The visit ended after its stream completed, so this view is leaving.
      if (status === 'complete' && signal?.aborted) return undefined

      let pending = waiting.get(position)
      if (!pending) waiting.set(position, (pending = deferred<void>()))

      // A complete stream sent every frame before it ended, so a view that asks for another one shows that frames went
      // missing. Recover outside React's render.
      if (status === 'complete') {
        status = 'failed'
        queueMicrotask(() => recoverDelivery?.(new Error(missingFrames)))
      }

      return pending.promise
    },
  }
}
