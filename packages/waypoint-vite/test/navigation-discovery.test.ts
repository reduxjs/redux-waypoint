import { defineStore } from '@reduxjs/waypoint'
import { expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { ComponentFrameWriter } from '../src/runtime/component-frames'
import { discoverNavigationComponents } from '../src/runtime/navigation-discovery'

const createStore = defineStore()
const route = { pathname: '/', pattern: '/' }

/** Resolve with `'waiting'` if the promise is still pending after the next task, or `'settled'` otherwise. */
function settledYet(promise: Promise<unknown>) {
  return Promise.race([
    promise.then(() => 'settled'),
    new Promise((resolve) => setTimeout(resolve)).then(() => 'waiting'),
  ])
}

test('an SSR entry that fails before reading releases its copy of Flight', async () => {
  const failure = new Error('SSR entry failed')
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  const cancel = vi.fn()
  const first = new Uint8Array([42])
  const flight = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(first)
    },
    cancel,
  })

  try {
    const frames = new ComponentFrameWriter(() => null)
    const shell = deferred<void>()
    const browser = discoverNavigationComponents(
      flight,
      createStore(route),
      new AbortController().signal,
      () => Promise.reject(failure),
      { finishShell: () => shell.resolve(), frames },
    )
    const reader = browser.getReader()

    // A missing frame can now use its local error view. The browser still receives the destination and stops waiting
    // for its shell.
    expect(await frames.stream.getReader().read()).toMatchObject({ done: true })
    await shell.promise
    expect(await reader.read()).toEqual({ done: false, value: first })
    expect(report).toHaveBeenCalledWith(failure)
    expect(cancel).not.toHaveBeenCalled()

    await reader.cancel()
    expect(cancel).toHaveBeenCalledOnce()
  } finally {
    report.mockRestore()
  }
})

test('SSR can finish even when the navigation has more Flight data to send', async () => {
  const flight = new TransformStream<Uint8Array, Uint8Array>()
  const writer = flight.writable.getWriter()
  const released = deferred<void>()
  const frames = new ComponentFrameWriter(() => null)

  const browser = discoverNavigationComponents(
    flight.readable,
    createStore(route),
    new AbortController().signal,
    async (input, { onAllReady }) => {
      // The decoder keeps reading a deferred field that the layout never rendered.
      const decoder = input.getReader()
      void decoder.read().then(
        () => released.resolve(),
        () => released.resolve(),
      )
      onAllReady()
      return new ReadableStream({ start: (controller) => controller.close() })
    },
    { finishShell() {}, frames },
  )

  await released.promise
  const reader = browser.getReader()
  const late = new Uint8Array([42])

  await writer.write(late)
  expect(await reader.read()).toEqual({ done: false, value: late })

  await writer.close()
  expect(await reader.read()).toMatchObject({ done: true })
})

test.each([true, false])('route-only refresh waits for SSR and reports successful=%s', async (successful) => {
  const allowRender = deferred<void>()
  const ready = deferred<boolean>()
  const flight = new ReadableStream<Uint8Array>({ start: (controller) => controller.close() })

  const browser = discoverNavigationComponents(
    flight,
    createStore(route),
    new AbortController().signal,
    async (_input, options) => {
      if (!('reachComponent' in options)) throw new Error('Expected discovery')
      await allowRender.promise
      if (!successful) options.reportPresentationFailure()
      options.onAllReady()
      return new ReadableStream({ start: (controller) => controller.close() })
    },
    { finishShell() {}, finishRefresh: ready.resolve },
  )

  // Flight is available to decode while React is still waiting for a selected dependency.
  expect((await browser.getReader().read()).done).toBe(true)
  allowRender.resolve()
  await expect(ready.promise).resolves.toBe(successful)
})

test.each([
  ['a navigation', false],
  ['a navigation with component frames', true],
])('%s finishes its shell once, when SSR writes the first HTML', async (_name, withFrames) => {
  const shell = deferred<void>()
  const finishShell = vi.fn(() => shell.resolve())
  const html = new TransformStream<Uint8Array, Uint8Array>()
  const writer = html.writable.getWriter()
  const frames = withFrames ? new ComponentFrameWriter(() => null) : undefined
  const flight = new ReadableStream<Uint8Array>({ start: (controller) => controller.close() })
  let rendering: AbortSignal | undefined

  discoverNavigationComponents(
    flight,
    createStore(route),
    new AbortController().signal,
    async (_input, { signal }) => {
      rendering = signal
      return html.readable
    },
    { finishShell, frames },
  )

  // React resolves the HTML stream before it writes the shell, which waits for the document's content.
  expect(await settledYet(shell.promise)).toBe('waiting')

  await writer.write(new Uint8Array([60]))
  await shell.promise

  // Only component frames need SSR to render the rest of the page.
  expect(rendering?.aborted).toBe(!withFrames)

  // With component frames, SSR writes the rest of the page too. Discovery closes the frames once it finishes.
  if (frames) {
    await writer.write(new Uint8Array([62]))
    await writer.close()
    await frames.stream.pipeTo(new WritableStream())
  }

  expect(finishShell).toHaveBeenCalledOnce()
})
