import type { Cursor, ServerMessage } from '../../../shared/cursors'

import { configureStore } from '@reduxjs/toolkit'
import { afterEach, expect, test, vi } from 'vitest'

import { idleMs } from '../../../shared/cursors'
import { connect } from '../../components/cursors/connection'
import { normalize, project } from '../../components/cursors/geometry'
import { cursors, selectDemoIds, selectRemoteIds } from '../../components/cursors/slice'

function visitor(id: string): Cursor {
  return { id, emoji: '🧭', country: null, color: '#7952cd', x: 0, y: 0, active: false }
}

test('coordinates scale across the document, including content below the fold', () => {
  const point = normalize({ x: 400, y: 1350 }, { width: 1600, height: 4500 })
  expect(point).toEqual({ x: 0.25, y: 0.3 })
  expect(project(point, { width: 400, height: 6000 })).toEqual({ x: 100, y: 1800 })
  expect(normalize({ x: -4, y: 6030 }, { width: 400, height: 6000 })).toEqual({ x: 0, y: 1 })
})

function createStore() {
  return configureStore({
    reducer: {
      cursors: cursors.reducer,
      waypoint: () => ({ pathname: '/', pattern: '/' }),
    },
  })
}

test('the demo keeps the current visitor and four stable rows while the overlay prioritizes recent movers', () => {
  const store = createStore()
  const { joinedRoom, visitorLeft, positionsReceived } = cursors.actions
  const remotes = Array.from({ length: 15 }, (_, index) => visitor(`id-${index}`))
  const self = visitor('local')
  store.dispatch(joinedRoom({ id: self.id, cursors: [...remotes, self], receivedAt: 0 }))
  const rows = selectDemoIds(store.getState())
  expect(rows).toEqual(['local', 'id-0', 'id-1', 'id-2', 'id-3'])
  expect(selectRemoteIds(store.getState())).toEqual([])

  function move(visitors: Cursor[], receivedAt: number) {
    const positions = visitors.map(({ id }) => ({ id, x: 0.25, y: 0.7 }))
    store.dispatch(positionsReceived({ positions, receivedAt }))
  }

  move(remotes.slice(0, 3), 100)
  move(remotes.slice(3), 200)
  move([self], 300)
  const ids = selectRemoteIds(store.getState())
  expect(ids).toHaveLength(12)
  expect(ids).not.toContain(self.id)
  expect(ids).not.toContain('id-0')
  expect(ids).toContain('id-14')
  move([visitor('id-14')], 400)
  expect(selectRemoteIds(store.getState())).toBe(ids)
  expect(selectDemoIds(store.getState())).toBe(rows)

  store.dispatch(visitorLeft('id-1'))
  move([visitor('id-1')], 500)
  expect(store.getState().cursors.byId['id-1']).toBeUndefined()
  expect(selectDemoIds(store.getState())).toEqual(['local', 'id-0', 'id-2', 'id-3', 'id-4'])
})

/** Drive the browser callbacks with a fake clock. The browser suite tests the wire against the real room. */
function setup() {
  vi.useFakeTimers()
  const page = Object.assign(new EventTarget(), { location: { origin: 'https://waypoint.reduxjs.org' } })
  const document = Object.assign(new EventTarget(), { hidden: false })
  const connections: Socket[] = []

  class Socket {
    static OPEN = 1
    readonly readyState = Socket.OPEN
    readonly url: URL
    readonly send = vi.fn()
    readonly close = vi.fn()
    onmessage?: (event: { data: string }) => void
    onclose?: () => void

    constructor(url: URL) {
      this.url = url
      connections.push(this)
    }

    receive(message: ServerMessage) {
      this.onmessage?.({ data: JSON.stringify(message) })
    }
  }

  vi.stubGlobal('window', page)
  vi.stubGlobal('document', document)
  vi.stubGlobal('WebSocket', Socket)

  const store = createStore()
  const room = connect(store.dispatch)
  const state = () => store.getState().cursors
  return { page, document, connections, room, state }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('the socket sends the latest sampled position and dispatches the positions echoed by the room together', () => {
  const { connections, room, state } = setup()
  const socket = connections[0]!
  expect(socket.url.href).toBe('wss://waypoint.reduxjs.org/cursors/home')
  expect(state().status).toBe('connecting')
  socket.receive({ type: 'snapshot', id: 'a', cursors: [visitor('a')] })
  socket.receive({ type: 'join', cursor: visitor('b') })
  room.changeEmoji('🦆')
  expect(socket.send).toHaveBeenCalledWith(JSON.stringify({ type: 'emoji', emoji: '🦆' }))
  socket.receive({ type: 'emoji', id: 'a', emoji: '🦆' })
  expect(state().byId.a?.emoji).toBe('🦆')

  room.move({ x: 0.1, y: 0.2 })
  vi.advanceTimersByTime(10)
  room.move({ x: 0.3, y: 0.4 })
  room.move({ x: 0.5, y: 0.6 })
  vi.advanceTimersByTime(70)
  expect(socket.send).toHaveBeenCalledTimes(3)
  expect(socket.send).toHaveBeenLastCalledWith(JSON.stringify({ type: 'move', x: 0.5, y: 0.6 }))
  expect(state().byId.a?.movedAt).toBeNull()

  const positions = [
    { id: 'a', x: 0.5, y: 0.6 },
    { id: 'b', x: 0.3, y: 0.2 },
  ]
  socket.receive({ type: 'positions', positions })
  for (const position of positions) {
    expect(state().byId[position.id]).toMatchObject({ ...position, movedAt: Date.now() })
  }
  socket.receive({ type: 'leave', id: 'b' })
  expect(state().byId.b).toBeUndefined()
  room.dispose()
  expect(state().status).toBe('off')
})

test('failures back off, replace the identity and restore the emoji without replaying stale movement', () => {
  const { connections, room, state } = setup()
  const first = connections[0]!
  first.receive({ type: 'snapshot', id: 'a', cursors: [visitor('a')] })
  room.changeEmoji('🚀')
  room.move({ x: 0.1, y: 0.2 })
  vi.advanceTimersByTime(idleMs)
  first.onclose?.()
  expect(state()).toEqual({ status: 'reconnecting', id: null, byId: {} })
  vi.advanceTimersByTime(499)
  expect(connections).toHaveLength(1)
  vi.advanceTimersByTime(126)
  connections[1]!.onclose?.()
  vi.advanceTimersByTime(999)
  expect(connections).toHaveLength(2)
  vi.advanceTimersByTime(251)
  const second = connections[2]!
  second.receive({ type: 'snapshot', id: 'b', cursors: [visitor('b')] })
  first.receive({ type: 'join', cursor: visitor('old') })
  expect(Object.keys(state().byId)).toEqual(['b'])
  expect(second.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'emoji', emoji: '🚀' }))
  second.onclose?.()
  room.dispose()
  vi.advanceTimersByTime(60_000)
  expect(connections).toHaveLength(3)
})

test('a stalled handshake times out and the next snapshot picks up movement made while joining', () => {
  const { connections, room, state } = setup()
  vi.advanceTimersByTime(10_000)
  expect(connections[0]!.close).toHaveBeenCalledOnce()
  expect(state().status).toBe('reconnecting')

  vi.advanceTimersByTime(625)
  const socket = connections[1]!
  room.move({ x: 0.6, y: 0.3 })
  expect(socket.send).not.toHaveBeenCalled()
  socket.receive({ type: 'snapshot', id: 'a', cursors: [visitor('a')] })
  expect(socket.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify({ type: 'move', x: 0.6, y: 0.3 }))
  room.dispose()
})

test('only hidden pages suspend, and returning from the back/forward cache opens one connection', () => {
  const { page, document, connections, room } = setup()
  page.dispatchEvent(new Event('blur'))
  expect(connections[0]!.close).not.toHaveBeenCalled()
  document.hidden = true
  document.dispatchEvent(new Event('visibilitychange'))
  page.dispatchEvent(new Event('pagehide'))
  expect(connections[0]!.close).toHaveBeenCalledTimes(1)
  document.hidden = false
  document.dispatchEvent(new Event('visibilitychange'))
  page.dispatchEvent(new Event('pageshow'))
  expect(connections).toHaveLength(2)
  room.dispose()
  page.dispatchEvent(new Event('pageshow'))
  expect(connections).toHaveLength(2)
})
