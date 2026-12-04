import type { ReactNode } from 'react'

import type {
  ComponentFrame,
  DocumentSlot,
  DocumentState,
  DocumentStore,
  DocumentContent,
  RenderComponent,
  ServerSlots,
  Slot,
} from './model'

import { StateUpdates } from './state-updates'

interface Deferred<Value> {
  promise: Promise<Value>
  resolve(value: Value): void
}

function deferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((yes) => {
    resolve = yes
  })

  return { promise, resolve }
}

type SlotState =
  | { status: 'registered'; render(): ReactNode; content: Deferred<ReactNode> }
  | { status: 'sent'; received: Deferred<void> }

/** RSC registers content inside-out. SSR requests only the slots its layouts render.
 * Hydration replays their Flight promises and never calls back into this object.
 */
export class DocumentSlots implements ServerSlots {
  private readonly initialState = deferred<DocumentState>()
  readonly updates = new StateUpdates()

  private readonly routes = new Map<number, Partial<Record<Slot, SlotState>>>()
  private finished = false

  private readonly positions = new Set<string>()
  private componentStream: ReadableStreamDefaultController<ComponentFrame> | undefined

  constructor(
    private readonly store: DocumentStore,
    private readonly renderComponent?: RenderComponent,
  ) {}

  reachComponent(position: string, file: string, caller: string) {
    if (this.finished || this.positions.has(position) || !this.renderComponent) return

    this.positions.add(position)
    this.componentStream?.enqueue({ position, content: this.renderComponent(file, caller) })
  }

  content(root: ReactNode): DocumentContent {
    const components =
      this.renderComponent &&
      new ReadableStream<ComponentFrame>({
        start: (controller) => {
          this.componentStream = controller
        },
        cancel: () => {
          this.componentStream = undefined
        },
      })

    return {
      root,
      ...(components && { components }),
      snapshot: this.initialState.promise,
    }
  }

  register(id: number, kind: Slot, render: () => ReactNode): DocumentSlot {
    const slots = this.routes.get(id) ?? {}
    const content = deferred<ReactNode>()

    slots[kind] = { status: 'registered', render, content }
    this.routes.set(id, slots)

    return { id, slot: kind, result: content.promise }
  }

  request(id: number, kind: Slot) {
    const slots = this.routes.get(id)
    const slot = slots?.[kind]
    if (!slots || slot?.status !== 'registered') return

    if (kind === 'pending') this.waitForSentContent(id)

    // A suspended render leaves the slot registered for React's next attempt.
    const content = slot.render()
    this.captureState()

    slots[kind] = { status: 'sent', received: deferred<void>() }
    slot.content.resolve(content)
  }

  acknowledge(id: number, kind: Slot) {
    const slots = this.routes.get(id)
    const slot = slots?.[kind]
    if (!slots || slot?.status !== 'sent') return

    slot.received.resolve()
    delete slots[kind]
    if (!slots.view && !slots.pending) this.routes.delete(id)
  }

  finish() {
    if (this.finished) return
    this.finished = true
    this.captureState()

    this.componentStream?.close()
    this.positions.clear()

    for (const slots of this.routes.values()) {
      for (const slot of Object.values(slots)) {
        if (slot.status === 'registered') slot.content.resolve(null)
        else slot.received.resolve()
      }
    }

    this.routes.clear()
  }

  // Try a view or a deeper fallback already in transit before showing this fallback.
  private waitForSentContent(id: number) {
    for (const [depth, slots] of this.routes) {
      if (depth >= id && slots.view?.status === 'sent') throw slots.view.received.promise
      if (depth > id && slots.pending?.status === 'sent') throw slots.pending.received.promise
    }
  }

  private captureState() {
    const state = this.store.getState()
    this.initialState.resolve(state)
    this.updates.capture(state)

    if (this.renderComponent) this.updates.follow(this.store)
  }
}
