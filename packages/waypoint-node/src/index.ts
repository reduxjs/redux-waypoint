import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http'

import { pipeline } from 'node:stream/promises'
import { TLSSocket } from 'node:tls'

/** Absolute-form carries its own origin. For origin-form, use the connection's scheme and the Host authority. */
function requestUrl(incoming: IncomingMessage): string {
  const target = incoming.url ?? '/'
  if (/^https?:\/\//i.test(target)) return target
  if (!target.startsWith('/')) throw new TypeError('Expected an absolute URL or an origin-form request target.')

  const socket = incoming.socket
  const scheme = socket instanceof TLSSocket ? 'https' : 'http'
  let host = incoming.headers.host

  if (host === undefined) {
    // HTTP/1.0 clients can omit Host. Use the local listener, bracketing IPv6 before appending its port.
    const address = socket.localAddress ?? 'localhost'
    host = socket.localFamily === 'IPv6' ? `[${address}]` : address
    if (socket.localPort !== undefined) host += `:${socket.localPort}`
  }

  if (!host || /[/\\@?#]/.test(host)) throw new TypeError('Invalid Host header.')

  return `${scheme}://${host}${target}`
}

function toRequest(incoming: IncomingMessage): Request {
  const headers = new Headers()

  for (const [name, value] of Object.entries(incoming.headers)) {
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item)
    } else if (value !== undefined) {
      headers.set(name, value)
    }
  }

  const method = incoming.method ?? 'GET'
  const hasBody = incoming.headers['transfer-encoding'] !== undefined || Number(incoming.headers['content-length']) > 0

  return new Request(requestUrl(incoming), {
    method,
    headers,
    body: method !== 'GET' && method !== 'HEAD' && hasBody ? incoming : null,
    duplex: 'half',
    signal: incoming.signal,
  })
}

async function writeResponse(request: Request, response: Response, outgoing: ServerResponse): Promise<void> {
  if (request.signal.aborted) {
    await response.body?.cancel()
    return
  }

  outgoing.statusCode = response.status
  if (response.statusText) outgoing.statusMessage = response.statusText
  // Node preserves individual Set-Cookie fields when given a Fetch Headers object.
  outgoing.setHeaders(response.headers)

  if (request.method === 'HEAD' || response.body === null) {
    outgoing.end()
    await response.body?.cancel()
    return
  }

  outgoing.flushHeaders()
  await pipeline(response.body, outgoing, { signal: request.signal })
}

/** Adapt a Fetch handler to a listener for Node's HTTP or HTTPS servers. Both bodies stream with backpressure. */
export function createNodeHandler(handle: (request: Request) => Response | Promise<Response>): RequestListener {
  return async (incoming, outgoing) => {
    let request: Request

    try {
      request = toRequest(incoming)
    } catch {
      outgoing.writeHead(400).end('Bad Request')
      return
    }

    try {
      await writeResponse(request, await handle(request), outgoing)
    } catch (error) {
      if (outgoing.destroyed) return
      console.error(error)

      if (outgoing.headersSent) outgoing.destroy()
      else outgoing.writeHead(500).end('Internal Server Error')
    }
  }
}
