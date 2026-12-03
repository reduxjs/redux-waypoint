import type { ReactNode } from 'react'

import type { DocumentState, ServerPresentation, Slot } from './model'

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

type RoutePart = {
  render(): ReactNode
  result: Deferred<ReactNode>
  delivery?: Deferred<void>
}

/**
 * SSR is the renderer that knows whether an ordinary layout renders its children and when
 * a suspended component retries. A slot asks for its Flight result there, then replays the
 * same Flight promise during hydration. Reused modules still have one slot per position.
 */
export class DocumentSlots implements ServerPresentation {
  readonly snapshot = deferred<DocumentState>()
  readonly updates = new StateUpdates()

  private finished = false
  private readonly nodes = new Map<number, Partial<Record<Slot, RoutePart>>>()

  constructor(private readonly getState: () => DocumentState) {}

  /** Publish loader changes in presentation order, even if an unrelated boundary is still pending. */
  private captureState() {
    const state = this.getState()

    this.snapshot.resolve(state)
    this.updates.capture(state)
  }

  register(id: number, kind: Slot, render: () => ReactNode) {
    const node = this.nodes.get(id) ?? {}
    const result = deferred<ReactNode>()

    node[kind] = { render, result }
    this.nodes.set(id, node)

    return result.promise
  }

  reach(id: number, kind: Slot) {
    const part = this.nodes.get(id)?.[kind]
    if (!part || part.delivery) return

    if (kind === 'pending') {
      // Once data is ready its JSX can still be in transit. Let SSR try that JSX before
      // showing an enclosing fallback. Ordinary data or native component suspension can
      // still reach the nearest Pending. Matched routes form a single ancestor chain.
      for (const [child, node] of this.nodes) {
        if (child >= id && node.view?.delivery) throw node.view.delivery.promise
        if (child > id && node.pending?.delivery) throw node.pending.delivery.promise
      }
    }

    const content = part.render()

    this.captureState()
    part.delivery = deferred<void>()
    part.result.resolve(content)
  }

  delivered(id: number, kind: Slot) {
    const node = this.nodes.get(id)
    if (!node) return

    node[kind]?.delivery?.resolve()

    delete node[kind]
    if (!node.view && !node.pending) this.nodes.delete(id)
  }

  finish() {
    if (this.finished) return
    this.finished = true
    this.captureState()
    this.updates.close()

    // A layout or Error view can omit descendants. Settle even unvisited slots so
    // Flight can close and the request can release their pending selections.
    for (const node of this.nodes.values()) {
      for (const part of Object.values(node)) {
        part.result.resolve(null)
        part.delivery?.resolve()
      }
    }
    this.nodes.clear()
  }
}
