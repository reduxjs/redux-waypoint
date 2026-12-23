import type { Cursor, ServerMessage } from '../../shared/cursors'

import { DurableObject } from 'cloudflare:workers'

import { emojis, idleMs } from '../../shared/cursors'
import { MovementBatch, parseMessage, RateLimit, visitorCountry } from './messages'

const colors = ['#7952cd', '#007e80', '#c24152', '#356bd4', '#b35513', '#2c844e', '#b83887', '#5056cb']

type Visitor = { cursor: Omit<Cursor, 'active'>; movedAt: number }

/** Attach only the public cursor and its activity time. Rate limits expire before hibernation. */
function createVisitor(request: Request): Visitor {
  const cursor = {
    id: crypto.randomUUID(),
    country: visitorCountry(new URL(request.url), request.cf?.country),
    color: colors[Math.floor(Math.random() * colors.length)]!,
    emoji: emojis[0],
    x: 0,
    y: 0,
  }

  return { cursor, movedAt: 0 }
}

class Session {
  readonly messages = new RateLimit(24)
  readonly changes = new RateLimit(8)
  readonly visitor: Visitor

  constructor(visitor: Visitor) {
    this.visitor = visitor
  }
}

export class CursorRoom extends DurableObject {
  private readonly sessions = new Map<WebSocket, Session>()
  private readonly joins = new RateLimit(16)
  private readonly movements = new MovementBatch((positions) => this.broadcast({ type: 'positions', positions }))

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    for (const socket of ctx.getWebSockets()) {
      const visitor: Visitor | null = socket.deserializeAttachment()
      if (visitor) this.sessions.set(socket, new Session(visitor))
    }
  }

  fetch(request: Request) {
    // Bound snapshot size and fan-out even when all visitors are moving.
    if (!this.joins.allow() || this.sessions.size >= 64) return new Response(null, { status: 429 })

    const { 0: client, 1: server } = new WebSocketPair()
    const visitor = createVisitor(request)
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment(visitor)

    this.broadcast({ type: 'join', cursor: { ...visitor.cursor, active: false } })
    this.sessions.set(server, new Session(visitor))

    const now = Date.now()
    const cursors = Array.from(this.sessions.values(), ({ visitor: { cursor, movedAt } }) => ({
      ...cursor,
      active: now - movedAt < idleMs,
    }))
    const snapshot: ServerMessage = { type: 'snapshot', id: visitor.cursor.id, cursors }
    server.send(JSON.stringify(snapshot))

    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer) {
    const session = this.sessions.get(socket)
    if (!session) return

    const message = session.messages.allow() && parseMessage(raw)
    if (!message || (message.type === 'emoji' && !session.changes.allow())) {
      socket.close(1008, 'Invalid or excessive updates')
      this.leave(socket)
      return
    }

    const { cursor } = session.visitor
    const { id } = cursor
    if (message.type === 'emoji') {
      if (cursor.emoji === message.emoji) return
      cursor.emoji = message.emoji
      this.broadcast({ type: 'emoji', id, emoji: cursor.emoji })
    } else {
      const { x, y } = message
      cursor.x = x
      cursor.y = y
      session.visitor.movedAt = Date.now()
      this.movements.queue({ id, x, y })
    }

    socket.serializeAttachment(session.visitor)
  }

  webSocketClose(socket: WebSocket, code: number, reason: string) {
    this.leave(socket)

    // Hibernatable sockets require an explicit reply. A 1006 disconnect has no Close frame to acknowledge.
    if (code === 1006 || socket.readyState === WebSocket.CLOSED) return

    if (code >= 1000 && code < 5000 && ![1004, 1005, 1015].includes(code)) {
      socket.close(code, reason)
    } else {
      socket.close()
    }
  }

  webSocketError(socket: WebSocket) {
    this.leave(socket)
    if (socket.readyState === WebSocket.OPEN) socket.close()
  }

  private leave(socket: WebSocket) {
    // A close event can wake the room after the departing socket has left getWebSockets().
    const visitor: Visitor | null = socket.deserializeAttachment()
    if (!visitor) return

    const { id } = visitor.cursor
    socket.serializeAttachment(null)
    this.sessions.delete(socket)
    this.movements.remove(id)
    this.broadcast({ type: 'leave', id })
  }

  private broadcast(message: ServerMessage) {
    const data = JSON.stringify(message)
    for (const socket of this.sessions.keys()) {
      try {
        socket.send(data)
      } catch {
        // A closing peer must not prevent the rest of the room from receiving its update.
        socket.close()
      }
    }
  }
}
