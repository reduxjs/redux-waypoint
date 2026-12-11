import type { ComponentFrame } from '../src/runtime/shared/flight-model'

import { componentResultKey, documentFrameKey, serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { expect, test, vi } from 'vitest'

import { readComponentFrames } from '../src/runtime/shared/component-frames'

test('two occurrences with equivalent props share a result key and keep distinct document frames', () => {
  const file = 'components/Badge.tsx'
  const first = serializeComponentInputs({ project: 'alpha', label: 'In "review"' })
  const second = serializeComponentInputs({ label: 'In "review"', project: 'alpha' })

  expect(componentResultKey(file, first)).toBe(JSON.stringify([file, first]))
  expect(componentResultKey(file, second)).toBe(componentResultKey(file, first))
  expect(documentFrameKey('left', file, first)).toBe(JSON.stringify(['left', file, first]))
  expect(documentFrameKey('right', file, second)).toBe(JSON.stringify(['right', file, first]))
})

test('hydration waits for its SSR position, while a new client mount never waits for a loader', async () => {
  const frames = new TransformStream<ComponentFrame, ComponentFrame>()
  const writer = frames.writable.getWriter()
  const delivery = new AbortController()

  const { read, complete } = readComponentFrames(frames.readable, delivery.signal, (error) => {
    throw error
  })

  function pending(position: string) {
    try {
      read(position, true)
    } catch (work) {
      if (work instanceof Promise) return work
      throw work
    }

    throw new Error('Expected a suspended position')
  }

  const first = pending('first')
  expect(pending('first')).toBe(first)

  const missing = pending('omitted')
  expect(read('client-only', false)).toBeUndefined()

  await writer.write({ key: 'first', content: 'First view' })
  await first

  expect(read('first', true)).toBe('First view')

  await writer.close()
  await missing
  await complete

  expect(read('omitted', true)).toBeUndefined()
  expect(read('first', false)).toBe('First view')

  delivery.abort()

  expect(read('first', false)).toBeUndefined()
})

test('retiring a document cancels the reader and wakes a suspended component', async () => {
  const cancel = vi.fn()
  const stream = new ReadableStream<ComponentFrame>({ cancel })
  const delivery = new AbortController()

  const { read, complete } = readComponentFrames(stream, delivery.signal, (error) => {
    throw error
  })

  let waiting: unknown
  try {
    read('pending', true)
  } catch (work) {
    waiting = work
  }

  expect(waiting).toBeInstanceOf(Promise)

  delivery.abort()
  await waiting
  await complete

  expect(cancel).toHaveBeenCalledOnce()
  expect(stream.locked).toBe(false)
  expect(read('pending', true)).toBeUndefined()
})
