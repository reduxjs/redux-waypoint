import { afterEach, expect, test, vi } from 'vitest'

import { emojis } from '../../shared/cursors'
import { allowedOrigin, MovementBatch, parseMessage, RateLimit, visitorCountry } from '../src/messages'

const production = new URL('https://waypoint.reduxjs.org/cursors/home')
const local = new URL('http://127.0.0.1:8788/cursors/home')

afterEach(() => {
  vi.useRealTimers()
})

test('only the production website can join the production room', () => {
  expect(allowedOrigin(production, production.origin)).toBe(true)
  for (const origin of [
    null,
    'null',
    'http://waypoint.reduxjs.org',
    'https://waypoint.reduxjs.org.example.com',
    'https://preview.workers.dev',
    'http://localhost:5173',
  ]) {
    expect(allowedOrigin(production, origin)).toBe(false)
  }
})

test('development accepts a loopback origin on another port', () => {
  expect(allowedOrigin(local, 'http://localhost:5173')).toBe(true)
  expect(allowedOrigin(local, 'https://[::1]:5173')).toBe(true)
  expect(allowedOrigin(local, 'http://localhost:5173@example.com')).toBe(false)
  expect(allowedOrigin(local, 'http://localhost.example.com:5173')).toBe(false)
  expect(allowedOrigin(local, production.origin)).toBe(false)
  expect(allowedOrigin(local, 'null')).toBe(false)
})

test('country codes are optional and local emulation never supplies a visitor location', () => {
  expect(visitorCountry(production, 'GB')).toBe('GB')
  expect(visitorCountry(local, 'GB')).toBeNull()
  for (const country of [undefined, null, 'XX', 'T1', 'US-CA', 'USA']) {
    expect(visitorCountry(production, country)).toBeNull()
  }
})

test('the protocol accepts normalized coordinates including both edges and all picker choices', () => {
  const edge = { type: 'move', x: 0, y: 1 }
  expect(parseMessage(JSON.stringify(edge))).toEqual(edge)
  for (const emoji of emojis) {
    const selection = { type: 'emoji', emoji }
    expect(parseMessage(JSON.stringify(selection))).toEqual(selection)
  }
})

test.each([
  'not JSON',
  'null',
  '{}',
  '{"type":"join"}',
  '{"type":"move","x":0.2}',
  '{"type":"move","x":-0.1,"y":1}',
  '{"type":"move","x":0,"y":1.1}',
  '{"type":"move","x":"0","y":0}',
  '{"type":"move","x":0,"y":1e999}',
  '{"type":"move","x":0,"y":1,"id":"someone else"}',
  '{"type":"emoji","emoji":"🐶"}',
  '{"type":"emoji","emoji":"🚀","country":"US"}',
  '{"type":"emoji","emoji":"🚀"}'.padEnd(129),
  new ArrayBuffer(4),
])('rejects malformed or untrusted messages %#', (message) => {
  expect(parseMessage(message)).toBeNull()
})

test('rate limits reset on demand without running an interval', () => {
  vi.useFakeTimers()
  const limit = new RateLimit(2)
  expect(limit.allow()).toBe(true)
  expect(limit.allow()).toBe(true)
  expect(limit.allow()).toBe(false)
  expect(vi.getTimerCount()).toBe(0)
  vi.advanceTimersByTime(1000)
  expect(limit.allow()).toBe(true)
})

test('a single batch keeps the latest move per visitor and omits departures', () => {
  vi.useFakeTimers()
  const send = vi.fn()
  const movements = new MovementBatch(send)
  movements.queue({ id: 'a', x: 0, y: 0.2 })
  movements.queue({ id: 'b', x: 1, y: 0.4 })
  movements.queue({ id: 'c', x: 1, y: 0.1 })

  vi.advanceTimersByTime(99)
  movements.queue({ id: 'a', x: 0.5, y: 0.8 })
  movements.remove('b')
  expect(send).not.toHaveBeenCalled()

  vi.advanceTimersByTime(1)
  expect(send).toHaveBeenCalledExactlyOnceWith([
    { id: 'a', x: 0.5, y: 0.8 },
    { id: 'c', x: 1, y: 0.1 },
  ])
  expect(vi.getTimerCount()).toBe(0)

  movements.queue({ id: 'a', x: 0.6, y: 0.4 })
  movements.remove('a')
  vi.advanceTimersByTime(100)
  expect(send).toHaveBeenCalledTimes(1)
  expect(vi.getTimerCount()).toBe(0)
})
