import type { IncomingHttpHeaders, IncomingMessage, RequestListener, ServerResponse } from 'node:http'
import type { Socket } from 'node:net'

import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { TLSSocket } from 'node:tls'

/** Reject characters that would change how a URL parser reads the Host header. */
const hostDelimiters = /[/\\@?#]/

/**
 * If an HTTP/1.0 request has no Host header, use the listener's address and port. IPv6 addresses need brackets
 * here.
 */
function listenerAuthority(socket: Socket): string {
  const address = socket.localAddress ?? 'localhost'
  const hostname = socket.localFamily === 'IPv6' ? `[${address}]` : address

  return socket.localPort === undefined ? hostname : `${hostname}:${socket.localPort}`
}

/**
 * An absolute request URL already has an origin. For a path like `/projects`, use the socket to choose HTTP or
 * HTTPS and the Host header for the hostname and port.
 */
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

/** Append each value separately when Node gives us an array of headers, as it does for Set-Cookie. */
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

/**
 * GET and HEAD have no Fetch body. For other methods, check Transfer-Encoding or a positive Content-Length
 * before using the incoming stream.
 */
function hasRequestBody(incoming: IncomingMessage, method: string): boolean {
  if (method === 'GET' || method === 'HEAD') return false

  const { headers } = incoming
  return headers['transfer-encoding'] !== undefined || Number(headers['content-length']) > 0
}

/** Use the incoming stream and abort signal for the Fetch request. An invalid target or Host results in a 400. */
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

/** Stream the handler's response to the client. If the client has already disconnected, cancel the body. */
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
  // Node 24 consumes a Web stream as an async iterable. Give pipeline a Node stream
  // so destruction cancels a pending read and waits for the body's cancel promise.
  await pipeline(Readable.fromWeb(response.body), outgoing, { signal: request.signal })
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

      // If the headers went out, it's too late to send a 500. Close the connection so the client sees an
      // incomplete response.
      if (outgoing.headersSent) outgoing.destroy()
      else outgoing.writeHead(500).end('Internal Server Error')
    }
  }
}
