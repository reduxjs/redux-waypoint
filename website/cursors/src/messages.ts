import type { ClientMessage, Position } from '../../shared/cursors'

import { isEmoji } from '../../shared/cursors'
import { site } from '../../shared/metadata'

const production = new URL(site).origin
const loopback = new Set(['localhost', '127.0.0.1', '[::1]'])

// Cloudflare prefixes the Worker name with either a branch preview name or a deployment ID.
const previewHost = /^[a-z0-9][a-z0-9-]*-redux-waypoint\.timdorr\.workers\.dev$/

function deployedSite(target: URL) {
  return target.origin === production || (target.protocol === 'https:' && previewHost.test(target.host))
}

/** A local Vite origin may use another port, but can only join a local Worker. */
export function allowedOrigin(target: URL, origin: string | null) {
  if (deployedSite(target)) return origin === target.origin
  if (!loopback.has(target.hostname) || !origin || !URL.canParse(origin)) return false

  const source = new URL(origin)
  return (
    source.origin === origin &&
    (source.protocol === 'http:' || source.protocol === 'https:') &&
    loopback.has(source.hostname)
  )
}

/** Local development may provide synthetic geolocation data. Never treat it as a real location. */
export function visitorCountry(target: URL, country: unknown) {
  if (!deployedSite(target) || typeof country !== 'string') return null
  return /^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null
}

function isCoordinate(value: unknown): value is number {
  return typeof value === 'number' && value >= 0 && value <= 1
}

/** Only the socket determines the sender. Never forward an untrusted payload to the room. */
export function parseMessage(raw: string | ArrayBuffer): ClientMessage | null {
  if (typeof raw !== 'string' || raw.length > 128) return null

  let message: unknown
  try {
    message = JSON.parse(raw)
  } catch {
    return null
  }

  if (!message || typeof message !== 'object' || !('type' in message)) return null

  if (message.type === 'emoji' && 'emoji' in message && isEmoji(message.emoji) && Object.keys(message).length === 2) {
    return { type: 'emoji', emoji: message.emoji }
  }

  if (
    message.type === 'move' &&
    'x' in message &&
    'y' in message &&
    isCoordinate(message.x) &&
    isCoordinate(message.y) &&
    Object.keys(message).length === 3
  ) {
    return { type: 'move', x: message.x, y: message.y }
  }

  return null
}

export class RateLimit {
  private count = 0
  private resetAt = 0
  private readonly perSecond: number

  constructor(perSecond: number) {
    this.perSecond = perSecond
  }

  allow() {
    const now = Date.now()
    if (now >= this.resetAt) {
      this.count = 0
      this.resetAt = now + 1000
    }

    return ++this.count <= this.perSecond
  }
}

/** Collapse bursts to one position per visitor. With no pending batch the room is free to hibernate. */
export class MovementBatch {
  private readonly pending = new Map<string, Position>()
  private readonly send: (positions: Position[]) => void
  private scheduled = false

  constructor(send: (positions: Position[]) => void) {
    this.send = send
  }

  queue(position: Position) {
    this.pending.set(position.id, position)
    if (this.scheduled) return

    this.scheduled = true
    setTimeout(() => {
      this.scheduled = false
      if (this.pending.size) this.send([...this.pending.values()])
      this.pending.clear()
    }, 100)
  }

  remove(id: string) {
    this.pending.delete(id)
  }
}
