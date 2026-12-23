import type { Dispatch } from '@reduxjs/toolkit'

import type { ClientMessage, Emoji, ServerMessage } from '../../../shared/cursors'
import type { Point } from './geometry'

import { emojis, idleMs } from '../../../shared/cursors'
import { cursors } from './slice'

const { connecting, disconnected, joinedRoom, visitorJoined, visitorLeft, positionsReceived, emojiChanged } =
  cursors.actions

/** One socket per visible homepage. Switching keyboard focus between windows doesn't affect visibility. */
export function connect(dispatch: Dispatch) {
  const url = new URL('/cursors/home', window.location.origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  let socket: WebSocket | undefined
  let retry: ReturnType<typeof setTimeout> | undefined
  let timeout: ReturnType<typeof setTimeout> | undefined
  let pending: ReturnType<typeof setTimeout> | undefined
  let attempts = 0
  let ready = false
  let emoji: Emoji = emojis[0]
  let point: Point | undefined
  let movedAt = 0
  let sentAt = 0

  function close() {
    clearTimeout(retry)
    clearTimeout(timeout)
    clearTimeout(pending)
    pending = undefined
    ready = false

    // Ignore events queued by an old connection after a new one has taken its place.
    const previous = socket
    socket = undefined
    previous?.close()
  }

  function reconnect() {
    close()
    dispatch(connecting('reconnecting'))
    const delay = Math.min(30_000, 500 * 2 ** attempts++)
    retry = setTimeout(open, delay + Math.random() * delay * 0.25)
  }

  function send(message: ClientMessage) {
    if (ready && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
  }

  function sendPosition() {
    pending = undefined
    if (!point || Date.now() - movedAt >= idleMs) return

    sentAt = Date.now()
    send({ type: 'move', ...point })
  }

  function receive(message: ServerMessage) {
    switch (message.type) {
      case 'snapshot':
        clearTimeout(timeout)
        attempts = 0
        ready = true
        dispatch(joinedRoom({ id: message.id, cursors: message.cursors, receivedAt: Date.now() }))
        if (emoji !== emojis[0]) send({ type: 'emoji', emoji })
        sendPosition()
        break
      case 'join':
        dispatch(visitorJoined({ cursor: message.cursor, receivedAt: Date.now() }))
        break
      case 'leave':
        dispatch(visitorLeft(message.id))
        break
      case 'emoji':
        dispatch(emojiChanged({ id: message.id, emoji: message.emoji }))
        break
      case 'positions':
        dispatch(positionsReceived({ positions: message.positions, receivedAt: Date.now() }))
        break
    }
  }

  function open() {
    if (socket || document.hidden) return
    clearTimeout(retry)
    if (attempts === 0) dispatch(connecting('connecting'))

    let current: WebSocket
    try {
      current = new WebSocket(url)
    } catch {
      reconnect()
      return
    }

    socket = current
    timeout = setTimeout(reconnect, 10_000)
    current.onclose = () => {
      if (socket === current) reconnect()
    }
    current.onmessage = (event) => {
      if (socket !== current) return

      let message: ServerMessage
      try {
        message = JSON.parse(event.data)
      } catch {
        reconnect()
        return
      }
      receive(message)
    }
  }

  function suspend() {
    close()
    attempts = 0
    dispatch(disconnected())
  }

  function visibilityChanged() {
    if (document.hidden) suspend()
    else open()
  }

  document.addEventListener('visibilitychange', visibilityChanged)
  window.addEventListener('pagehide', suspend)
  window.addEventListener('pageshow', open)
  open()

  return {
    changeEmoji(next: Emoji) {
      emoji = next
      send({ type: 'emoji', emoji })
    },
    move(next: Point) {
      point = next
      movedAt = Date.now()
      if (!ready || pending !== undefined) return

      // Keep the last event in each 80 ms window, including when the mouse stops.
      pending = setTimeout(sendPosition, Math.max(0, sentAt + 80 - movedAt))
    },
    dispose() {
      document.removeEventListener('visibilitychange', visibilityChanged)
      window.removeEventListener('pagehide', suspend)
      window.removeEventListener('pageshow', open)
      suspend()
    },
  }
}
