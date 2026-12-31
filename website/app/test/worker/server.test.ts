import { expect, test, vi } from 'vitest'

import { fetch } from '../../server'

// Exercise requests that HTTP clients reject before sending them to workerd.
vi.mock('cloudflare:workers', () => ({ DurableObject: class {}, exports: {} }))

const origin = 'https://waypoint.reduxjs.org'

test.each([
  ['POST', 'websocket'],
  ['GET', 'other'],
])('rejects %s with Upgrade: %s before reaching the room or Waypoint', async (method, upgrade) => {
  const request = new Request(origin + '/cursors/home', { method, headers: { Origin: origin, Upgrade: upgrade } })
  const waypoint = vi.fn()
  const response = await fetch(request, waypoint)
  expect(response.status).toBe(426)
  expect(waypoint).not.toHaveBeenCalled()
})

test('passes other requests to Waypoint once and returns its response', async () => {
  const request = new Request(origin + '/cursors/other', { headers: { Upgrade: 'websocket' } })
  const response = new Response('Not found', { status: 404 })
  const waypoint = vi.fn(async () => response)
  expect(await fetch(request, waypoint)).toBe(response)
  expect(waypoint).toHaveBeenCalledExactlyOnceWith(request)
})
