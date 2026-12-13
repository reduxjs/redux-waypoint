import type { Destination, PathOptions } from '../navigation/destination'
import type { HostInstance } from './module-types'
import type { HostResponseInit } from './response'

import { destinationHref } from '../navigation/destination'

// Core also compiles without DOM or Node globals. Only the implementation needs these constructors.
declare const URL: new (input: string, base: string) => { origin: string; href: string }
declare const Response: new (
  body: null,
  init: { status: number; headers: HostResponseInit['headers'] | undefined },
) => { headers: { set(name: string, value: string): void } }

const redirectStatuses = [301, 302, 303, 307, 308] as const

/**
 * Node's Response constructor names an internal undici type. The host's fetch signature names the global
 * Response instead, so a loader returning redirect() can emit a portable declaration.
 */
type HostResponse = typeof globalThis extends {
  fetch(...args: never[]): Promise<infer Result extends HostInstance<'Response'>>
}
  ? Result
  : HostInstance<'Response'>

type RedirectOptions<To extends string> = {
  status?: (typeof redirectStatuses)[number]
  headers?: HostResponseInit['headers']
} & PathOptions<To>

type UnsafePath = `//${string}` | `${string}${'\\' | '\t' | '\n' | '\r'}${string}` | `${string} `

/** Keep navigation's completions for an open string and check each literal before accepting it as a template. */
type RedirectDestination<To extends string> = string extends To
  ? Destination<To>
  : To extends `/${string}`
    ? To extends UnsafePath
      ? 'Use a single leading slash and remove backslashes, control characters and trailing whitespace.'
      : Destination<To>
    : 'Use an internal redirect path beginning with a single slash.'

function isInternalPath(path: string): boolean {
  return typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')
}

/**
 * Return a native Response redirecting to a root-relative path. Return or throw it from a loader, action or
 * middleware. The default status is 303 (See Other). Use a native Response directly for external redirects.
 *
 * Templates take the same params as Link. A search object replaces the existing query and keeps the fragment.
 * The destination sets Location even when the supplied headers include one.
 *
 * @example
 * return redirect('/projects/:projectId', { params: { projectId }, search: { tab: 'settings' } })
 */
export function redirect<const To extends string>(
  to: RedirectDestination<To>,
  ...options: {} extends RedirectOptions<NoInfer<To>>
    ? [options?: RedirectOptions<NoInfer<To>>]
    : [options: RedirectOptions<NoInfer<To>>]
): HostResponse
export function redirect(to: string, options: RedirectOptions<string> = {}) {
  if (!isInternalPath(to)) throw new TypeError('redirect() requires an internal path beginning with a single slash.')

  const { status = 303, headers } = options
  if (!redirectStatuses.includes(status)) {
    throw new RangeError('redirect() requires status 301, 302, 303, 307 or 308.')
  }

  // URL normalization can turn "/a/..//host" into "//host". Check the path a client would receive after
  // removing the temporary origin. Slicing href also preserves an explicit empty query or fragment.
  const origin = 'https://waypoint.invalid'
  const url = new URL(destinationHref(to, options), origin)
  const location = url.href.slice(origin.length)
  if (url.origin !== origin || !isInternalPath(location)) {
    throw new TypeError('redirect() must resolve to an internal path.')
  }

  const result = new Response(null, { status, headers })
  result.headers.set('Location', location)
  return result
}
