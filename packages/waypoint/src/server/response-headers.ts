/**
 * Headers that describe the body Waypoint renders, which only Waypoint and the server know: its type, framing,
 * encoding, digests and validators. Waypoint never answers a conditional request with 304, so a route can't promise an
 * `ETag` or `Last-Modified` either. Middleware can still set any of them.
 */
export const renderedBodyHeaders = new Set([
  'accept-ranges',
  'content-digest',
  'content-encoding',
  'content-length',
  'content-range',
  'content-type',
  'digest',
  'etag',
  'last-modified',
  'repr-digest',
  'trailer',
  'transfer-encoding',
])

/**
 * Headers that describe a response's body. A 500 page that replaces the body sets its own `Content-Type`. A route may
 * choose the body's language, location and disposition for the page it renders, but they don't fit the 500 page.
 */
export const bodyHeaders = new Set([
  ...renderedBodyHeaders,
  'content-disposition',
  'content-language',
  'content-location',
])

/** Headers that choose how long a cache keeps a response, besides `Cache-Control`. CDNs prefer their own headers. */
export function isCachePolicy(name: string) {
  return (
    name === 'expires' || name === 'surrogate-control' || name === 'edge-control' || name.endsWith('cdn-cache-control')
  )
}

/** Whether `Cache-Control` forbids every cache from storing the response. */
export function hasNoStore(headers: Headers) {
  return /\bno-store\b/i.test(headers.get('Cache-Control') ?? '')
}

/** Replace every cache policy, including the CDNs' own headers, with `Cache-Control: no-store`. */
export function setNoStore(headers: Headers) {
  for (const name of [...headers.keys()]) {
    if (isCachePolicy(name)) headers.delete(name)
  }
  headers.set('Cache-Control', 'no-store')
}

/**
 * Add `values` to the `Vary` header, keeping each field name once, as first spelled. A `*` already varies on
 * everything, so it replaces the list.
 */
export function varyOn(headers: Headers, values: string) {
  const fields = [headers.get('Vary'), values].flatMap((list) => list?.split(',') ?? [])
  const names = new Map<string, string>()

  for (const field of fields) {
    const name = field.trim()
    if (name && !names.has(name.toLowerCase())) names.set(name.toLowerCase(), name)
  }

  if (names.size === 0) return
  headers.set('Vary', names.has('*') ? '*' : [...names.values()].join(', '))
}
