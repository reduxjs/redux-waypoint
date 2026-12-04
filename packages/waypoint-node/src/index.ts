import type { IncomingHttpHeaders, IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'

import { pipeline } from 'node:stream/promises'
import { TLSSocket } from 'node:tls'

/** Delimiters that would end the authority early or add userinfo, changing the origin a Host describes. */
const hostDelimiters = /[/\\@?#]/

/** HTTP/1.0 clients can omit Host. Use the local listener, bracketing IPv6 before appending its port. */
function listenerAuthority(socket: Socket): string {
  const address = socket.localAddress ?? 'localhost'
  const hostname = socket.localFamily === 'IPv6' ? `[${address}]` : address

  return socket.localPort === undefined ? hostname : `${hostname}:${socket.localPort}`
}

/** Absolute-form carries its own origin. For origin-form, use the connection's scheme and the Host authority. */
function requestUrl(incoming: IncomingMessage): string {
  const target = incoming.url ?? '/'
  if (/^https?:\/\//i.test(target)) return target
  if (!target.startsWith('/')) throw new TypeError('Expected an absolute URL or an origin-form request target.')

  const { socket } = incoming
  const scheme = socket instanceof TLSSocket ? 'https' : 'http'
  const host = incoming.headers.host ?? listenerAuthority(socket)

  if (!host || hostDelimiters.test(host)) throw new TypeError('Invalid Host header.')

  return `${scheme}://${host}${target}`
}

/** Node joins most repeated fields into one value, but keeps fields such as Set-Cookie as arrays. */
function toFetchHeaders(incomingHeaders: IncomingHttpHeaders): Headers {
  const headers = new Headers()

  for (const [name, value] of Object.entries(incomingHeaders)) {
    if (Array.isArray(value)) {
      for (const fieldValue of value) headers.append(name, fieldValue)
    } else if (value !== undefined) {
      headers.set(name, value)
    }
  }

  return headers
}

/** Fetch forbids a GET or HEAD body. Other methods have one only when the client framed it. */
function hasRequestBody(incoming: IncomingMessage, method: string): boolean {
  if (method === 'GET' || method === 'HEAD') return false

  const { headers } = incoming
  return headers['transfer-encoding'] !== undefined || Number(headers['content-length']) > 0
}

/** Convert a Node request to a Fetch Request, throwing when its target or Host is invalid. */
function toRequest(incoming: IncomingMessage): Request {
  const headers = toFetchHeaders(incoming.headers)
  const method = incoming.method ?? 'GET'

  return new Request(requestUrl(incoming), {
    method,
    headers,
    body: hasRequestBody(incoming, method) ? incoming : null,
    duplex: 'half',
    signal: incoming.signal,
  })
}

/** Write a Fetch Response to the Node response, discarding it when the request was aborted. */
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

      // Once headers are sent, closing the connection is the only way left to signal the failure.
      if (outgoing.headersSent) outgoing.destroy()
      else outgoing.writeHead(500).end('Internal Server Error')
    }
  }
}
