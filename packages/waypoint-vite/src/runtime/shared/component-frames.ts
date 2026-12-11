import type { ReactNode } from 'react'

import type { ComponentFrame, RenderComponent } from './flight-model'

/**
 * A render may retry a component several times. Send a frame on its first visit
 * and close the stream when SSR has finished discovering components.
 */
export class ComponentFrameWriter {
  private readonly reached = new Set<string>()
  private controller: ReadableStreamDefaultController<ComponentFrame> | undefined

  readonly stream = new ReadableStream<ComponentFrame>({
    start: (controller) => {
      this.controller = controller
    },
    cancel: () => {
      this.controller = undefined
      this.reached.clear()
    },
  })

  constructor(private readonly render: RenderComponent) {}

  reach = (key: string, file: string, caller: string) => {
    if (!this.controller || this.reached.has(key)) return

    this.reached.add(key)
    this.controller.enqueue({ key, content: this.render(file, caller) })
  }

  close = () => {
    this.controller?.close()
    this.controller = undefined
    this.reached.clear()
  }
}

/** Retry a component when its frame arrives or the delivery stops producing frames. */
type Waiter = { promise: Promise<void>; wake(): void }

function createWaiter(): Waiter {
  let wake!: () => void
  const promise = new Promise<void>((resolve) => {
    wake = resolve
  })

  return { promise, wake }
}

/**
 * Each delivery has its own results. SSR and hydration agree on position keys for the
 * initial document. A navigation uses the module and caller inputs as its frame key.
 */
export function readComponentFrames(
  stream: ReadableStream<ComponentFrame>,
  signal: AbortSignal,
  onError: (error: unknown) => void,
  onRead?: (key: string) => void,
) {
  const reader = stream.getReader()
  const received = new Map<string, ReactNode>()
  const waiting = new Map<string, Waiter>()
  let closed = false

  /** Discard these frames as soon as another destination takes over. */
  function abort() {
    received.clear()

    if (!closed) void reader.cancel(signal.reason).catch(() => {})
  }

  /** Multiple occurrences waiting for the same key can retry together. */
  async function consume() {
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()

    try {
      while (!signal.aborted) {
        const frame = await reader.read()
        if (frame.done || signal.aborted) break

        const { key, content } = frame.value
        received.set(key, content)
        waiting.get(key)?.wake()
        waiting.delete(key)
      }
    } catch (error) {
      if (!signal.aborted) throw error
    } finally {
      closed = true

      for (const waiter of waiting.values()) waiter.wake()
      waiting.clear()

      reader.releaseLock()

      // Already received frames remain usable until the delivery is retired.
      if (!signal.aborted) signal.addEventListener('abort', () => received.clear(), { once: true })
      signal.removeEventListener('abort', abort)
    }
  }

  const complete = consume()
  void complete.catch(onError)

  /** Both a suspended view and the shell handshake can wait for the same frame. */
  function arrived(key: string) {
    if (received.has(key) || closed || signal.aborted) return undefined

    let waiter = waiting.get(key)
    if (!waiter) {
      waiter = createWaiter()
      waiting.set(key, waiter)
    }

    return waiter.promise
  }

  function read(key: string, waitForFrame: boolean) {
    if (signal.aborted) return undefined
    if (received.has(key)) {
      onRead?.(key)
      return received.get(key)
    }

    const pending = waitForFrame && arrived(key)
    if (pending) throw pending
    return undefined
  }

  return { read, arrived, complete }
}
