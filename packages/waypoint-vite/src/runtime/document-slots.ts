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
 * A registered slot waits until SSR renders that part of the tree. Once RSC sends the content, the slot waits
 * for SSR to acknowledge it.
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

  /** The key is the route's index in this request's matched chain. */
  private readonly routes = new Map<number, RouteSlots>()

  private readonly reachedPositions = new Set<string>()
  private componentFrames: ReadableStreamDefaultController<ComponentFrame> | undefined

  constructor(
    private readonly store: DocumentStore,
    private readonly renderComponent?: RenderComponent,
  ) {}

  /** Send a component frame the first time SSR reaches this position. React may visit it again after suspending. */
  reachComponent(position: string, file: string, caller: string) {
    if (this.finished || this.reachedPositions.has(position) || !this.renderComponent) return

    this.reachedPositions.add(position)
    this.componentFrames?.enqueue({ position, content: this.renderComponent(file, caller) })
  }

  /**
   * Give Flight the root and its initial store snapshot. Include a stream for managed components when the app
   * has any.
   */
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

  /** Save the render function until SSR asks for this view or its Pending fallback. */
  register(id: number, kind: Slot, render: () => ReactNode): DocumentSlot {
    const routeSlots = this.routes.get(id) ?? {}
    const content = deferred<ReactNode>()

    routeSlots[kind] = { status: 'registered', render, content }
    this.routes.set(id, routeSlots)

    return { id, slot: kind, result: content.promise }
  }

  /** Run the slot's renderer when SSR asks for its content. */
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

  /** SSR has rendered this content. Any fallback waiting for it can now retry. */
  acknowledge(id: number, kind: Slot) {
    const routeSlots = this.routes.get(id)
    const slot = routeSlots?.[kind]
    if (!routeSlots || slot?.status !== 'sent') return

    slot.received.resolve()
    delete routeSlots[kind]
    if (!routeSlots.view && !routeSlots.pending) this.routes.delete(id)
  }

  /** Let Flight finish even when a layout omitted a child. Resolve slots SSR never requested with `null`. */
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

  /**
   * Give SSR a chance to render content we've already sent for this route or a child before showing a fallback
   * here.
   */
  private waitForSentContent(id: number) {
    for (const [depth, routeSlots] of this.routes) {
      if (depth >= id && routeSlots.view?.status === 'sent') throw routeSlots.view.received.promise
      if (depth > id && routeSlots.pending?.status === 'sent') throw routeSlots.pending.received.promise
    }
  }

  /**
   * The first snapshot initializes the browser store. After that, send changes. Managed component loaders can
   * dispatch between route renders, so subscribe to the store when the app uses them.
   */
  private captureState() {
    const state = this.store.getState()
    this.initialState.resolve(state)
    this.updates.capture(state)

    if (this.renderComponent) this.updates.follow(this.store)
  }
}
