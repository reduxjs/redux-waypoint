import type { ReactNode } from 'react'

import type { ComponentFrame } from './model'

/** Hydration can retry this position when its frame arrives or when the stream closes. */
type Waiter = { promise: Promise<void>; wake(): void }

/** A pending promise paired with the function that resolves it. */
function createWaiter(): Waiter {
  let wake!: () => void
  const promise = new Promise<void>((resolve) => {
    wake = resolve
  })

  return { promise, wake }
}

/**
 * SSR announces positions as it encounters them. Hydration can ask for a position
 * before its frame arrives. A finished or retired delivery can never supply a new one.
 */
export function readComponentFrames(
  stream: ReadableStream<ComponentFrame>,
  signal: AbortSignal,
  onError: (error: unknown) => void,
) {
  const reader = stream.getReader()
  const received = new Map<string, ReactNode>()
  const waiting = new Map<string, Waiter>()
  let closed = false

  /** Once another document takes over, discard the old frames and stop reading its stream. */
  function abort() {
    received.clear()

    if (!closed) void reader.cancel(signal.reason).catch(() => {})
  }

  /** Wake each waiting component as soon as its own frame arrives. */
  async function consume() {
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()

    try {
      while (!signal.aborted) {
        const frame = await reader.read()
        if (frame.done || signal.aborted) break

        const { position, content } = frame.value
        received.set(position, content)
        waiting.get(position)?.wake()
        waiting.delete(position)
      }
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      closed = true

      for (const waiter of waiting.values()) waiter.wake()
      waiting.clear()

      reader.releaseLock()

      // Keep completed positions available for hydration until this document is retired.
      if (!signal.aborted) signal.addEventListener('abort', () => received.clear(), { once: true })
      signal.removeEventListener('abort', abort)
    }
  }

  void consume().catch(onError)

  /**
   * During hydration, wait for SSR's frame if it could still arrive. For a new browser mount, return `undefined`
   * if this position has no frame.
   */
  return function read(position: string, hydrating: boolean) {
    if (signal.aborted) return undefined
    if (received.has(position)) return received.get(position)
    if (closed || !hydrating) return undefined

    let waiter = waiting.get(position)
    if (!waiter) {
      waiter = createWaiter()
      waiting.set(position, waiter)
    }

    throw waiter.promise
  }
}
