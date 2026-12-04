import type { ReactNode } from 'react'

import type {
  ComponentFrame,
  DocumentContent,
  DocumentSlot,
  DocumentState,
  DocumentStore,
  RenderComponent,
  ServerSlots,
  Slot,
} from './model'

import { StateUpdates } from './state-updates'

interface Deferred<Value> {
  promise: Promise<Value>
  resolve(value: Value): void
}

/** Create a promise together with the function that resolves it. */
function deferred<Value>(): Deferred<Value> {
  let resolve!: (value: Value) => void
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise
  })

  return { promise, resolve }
}

/**
 * RSC registers each slot's renderer. When React reaches the slot during SSR, it requests the content,
 * which renders and travels through Flight. SSR acknowledges the slot once it renders that content.
 */
type SlotState =
  | { status: 'registered'; render(): ReactNode; content: Deferred<ReactNode> }
  | { status: 'sent'; received: Deferred<void> }

type RouteSlots = Partial<Record<Slot, SlotState>>

/**
 * RSC registers content inside-out. SSR requests only the slots its layouts render.
 * Hydration replays their Flight promises and never calls back into this object.
 */
export class DocumentSlots implements ServerSlots {
  readonly updates = new StateUpdates()
  private readonly initialState = deferred<DocumentState>()
  private finished = false

  /** Keyed by each route's position in the matched chain. */
  private readonly routes = new Map<number, RouteSlots>()

  private readonly reachedPositions = new Set<string>()
  private componentFrames: ReadableStreamDefaultController<ComponentFrame> | undefined

  constructor(
    private readonly store: DocumentStore,
    private readonly renderComponent?: RenderComponent,
  ) {}

  /** Render a managed component SSR reached and send it as a component frame, once per position. */
  reachComponent(position: string, file: string, caller: string) {
    if (this.finished || this.reachedPositions.has(position) || !this.renderComponent) return

    this.reachedPositions.add(position)
    this.componentFrames?.enqueue({ position, content: this.renderComponent(file, caller) })
  }

  /** The document's Flight model: its root, initial state, and any managed component frames SSR reaches. */
  content(root: ReactNode): DocumentContent {
    const snapshot = this.initialState.promise
    if (!this.renderComponent) return { root, snapshot }

    const components = new ReadableStream<ComponentFrame>({
      start: (controller) => {
        this.componentFrames = controller
      },
      cancel: () => {
        this.componentFrames = undefined
      },
    })

    return { root, components, snapshot }
  }

  /** Hold a route's view or Pending renderer as a slot whose content resolves when SSR requests it. */
  register(id: number, kind: Slot, render: () => ReactNode): DocumentSlot {
    const routeSlots = this.routes.get(id) ?? {}
    const content = deferred<ReactNode>()

    routeSlots[kind] = { status: 'registered', render, content }
    this.routes.set(id, routeSlots)

    return { id, slot: kind, result: content.promise }
  }

  /** Render a registered slot that SSR reached and send its content through Flight. */
  request(id: number, kind: Slot) {
    const routeSlots = this.routes.get(id)
    const slot = routeSlots?.[kind]
    if (!routeSlots || slot?.status !== 'registered') return

    if (kind === 'pending') this.waitForSentContent(id)

    // A suspended render leaves the slot registered for React's next attempt.
    const content = slot.render()
    this.captureState()

    routeSlots[kind] = { status: 'sent', received: deferred<void>() }
    slot.content.resolve(content)
  }

  /** Record that SSR rendered a sent slot's content, releasing any fallback waiting on it. */
  acknowledge(id: number, kind: Slot) {
    const routeSlots = this.routes.get(id)
    const slot = routeSlots?.[kind]
    if (!routeSlots || slot?.status !== 'sent') return

    slot.received.resolve()
    delete routeSlots[kind]
    if (!routeSlots.view && !routeSlots.pending) this.routes.delete(id)
  }

  /** Settle every outstanding slot so Flight can finish. A slot SSR never requested sends no content. */
  finish() {
    if (this.finished) return
    this.finished = true
    this.captureState()

    this.componentFrames?.close()
    this.reachedPositions.clear()

    for (const routeSlots of this.routes.values()) {
      for (const slot of Object.values(routeSlots)) {
        if (slot.status === 'registered') slot.content.resolve(null)
        else slot.received.resolve()
      }
    }

    this.routes.clear()
  }

  /** Before showing a fallback, wait for a view at or below its route, or a deeper fallback, already in transit. */
  private waitForSentContent(id: number) {
    for (const [depth, routeSlots] of this.routes) {
      if (depth >= id && routeSlots.view?.status === 'sent') throw routeSlots.view.received.promise
      if (depth > id && routeSlots.pending?.status === 'sent') throw routeSlots.pending.received.promise
    }
  }

  /**
   * The first sample becomes the document's initial state. Later samples stream as updates.
   * Managed components render outside route slots, so with them every later dispatch streams too.
   */
  private captureState() {
    const state = this.store.getState()
    this.initialState.resolve(state)
    this.updates.capture(state)

    if (this.renderComponent) this.updates.follow(this.store)
  }
}
