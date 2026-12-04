import { defineStore } from '@reduxjs/waypoint'
import { expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { ComponentFrameWriter } from '../src/runtime/component-frames'
import { discoverNavigationComponents } from '../src/runtime/navigation-discovery'

const createStore = defineStore()
const route = { pathname: '/', pattern: '/' }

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
    const browser = discoverNavigationComponents(flight, frames, createStore(route), new AbortController().signal, () =>
      Promise.reject(failure),
    )
    const reader = browser.getReader()

    // A missing frame can now use its local error view. The browser still receives the destination.
    expect(await frames.stream.getReader().read()).toMatchObject({ done: true })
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
    frames,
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
    undefined,
    createStore(route),
    new AbortController().signal,
    async (_input, options) => {
      if (!('reachComponent' in options)) throw new Error('Expected discovery')
      await allowRender.promise
      if (!successful) options.reportPresentationFailure()
      options.onAllReady()
      return new ReadableStream({ start: (controller) => controller.close() })
    },
    ready.resolve,
  )

  // Flight is available to decode while React is still waiting for a selected dependency.
  expect((await browser.getReader().read()).done).toBe(true)
  allowRender.resolve()
  await expect(ready.promise).resolves.toBe(successful)
})
