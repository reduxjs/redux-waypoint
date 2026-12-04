import type { ReactNode } from 'react'

import type { ComponentFrame } from './model'

/** SSR announces positions as it encounters them. Hydration can ask for a position
 * before its frame arrives. A finished or retired delivery can never supply a new one.
 */
export function readComponentFrames(
  stream: ReadableStream<ComponentFrame>,
  signal: AbortSignal,
  onError: (error: unknown) => void,
) {
  const reader = stream.getReader()
  const received = new Map<string, ReactNode>()
  const waiting = new Map<string, { promise: Promise<void>; wake(): void }>()
  let closed = false

  function abort() {
    received.clear()

    if (!closed) void reader.cancel(signal.reason).catch(() => {})
  }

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

      for (const pending of waiting.values()) pending.wake()
      waiting.clear()

      reader.releaseLock()

      // Keep completed positions available for hydration until this document is retired.
      if (!signal.aborted) signal.addEventListener('abort', () => received.clear(), { once: true })
      signal.removeEventListener('abort', abort)
    }
  }

  void consume().catch(onError)

  return function read(position: string, hydrating: boolean) {
    if (signal.aborted) return undefined
    if (received.has(position)) return received.get(position)
    if (closed || !hydrating) return undefined

    let pending = waiting.get(position)
    if (!pending) {
      let wake!: () => void
      const promise = new Promise<void>((resolve) => {
        wake = resolve
      })

      pending = { promise, wake }
      waiting.set(position, pending)
    }

    throw pending.promise
  }
}
