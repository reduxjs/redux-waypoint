import type { HostInstance } from './modules/module-types'

import { parseCookie, stringifySetCookie } from 'cookie'

/** Attributes shared by a cookie's writes. Without a lifetime, the cookie lasts for the browser session. */
export interface CookieOptions {
  /** Defaults to the entire site (`/`). */
  path?: string
  /** Omit to restrict the cookie to the current host. */
  domain?: string
  /** Lifetime in whole seconds. Takes precedence over `expires`. */
  maxAge?: number
  /** Absolute expiration date. */
  expires?: Date
  /** Keep the cookie out of page scripts. Defaults to true. */
  httpOnly?: boolean
  /** Require HTTPS. Set this explicitly on HTTPS deployments. */
  secure?: boolean
  /** Defaults to `'lax'`. Cross-site cookies (`'none'`) require `secure: true`. */
  sameSite?: 'lax' | 'strict' | 'none'
}

/** A named string cookie. Each operation uses the request or response headers you pass it. */
export interface Cookie {
  /** Read the first matching value, or undefined if absent. Treat the result as untrusted input. */
  get(source: HostInstance<'Request'> | HostInstance<'Headers'>): string | undefined
  /** Append a Set-Cookie field. Options override the defaults for this write only. */
  set(headers: HostInstance<'Headers'>, value: string, options?: CookieOptions): void
  /** Expire the cookie. Repeat any path or domain overrides used when setting it. */
  clear(headers: HostInstance<'Headers'>, options?: Omit<CookieOptions, 'maxAge' | 'expires'>): void
}

// The implementation also compiles without host globals. It needs only these two Fetch operations.
interface CookieHeaders {
  get(name: string): string | null
  append(name: string, value: string): void
}

/**
 * Define a cookie once for use in middleware, loaders and actions. Values are percent-encoded as needed.
 * A malformed escape leaves the original value intact. No value is parsed as JSON or verified.
 *
 * @example
 * const preferences = createCookie('preferences', { maxAge: 60 * 60 * 24 * 30 })
 * const layout = preferences.get(request)
 * preferences.set(response.headers, 'compact')
 */
/* @__NO_SIDE_EFFECTS__ */
export function createCookie(name: string, options: CookieOptions = {}): Cookie {
  // The serializer accepts a broader range of names than the HTTP token grammar.
  if (typeof name !== 'string' || !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) {
    throw new TypeError('A cookie name must be an HTTP token.')
  }

  const defaults: CookieOptions = { path: '/', httpOnly: true, sameSite: 'lax', secure: false, ...options }

  function write(headers: CookieHeaders, value: string, overrides?: CookieOptions) {
    const attributes = { ...defaults, ...overrides }
    const { path, domain, httpOnly, secure, sameSite } = attributes

    if (typeof value !== 'string') throw new TypeError('A cookie value must be a string.')
    if (typeof path !== 'string' || !path.startsWith('/')) throw new TypeError('A cookie path must start with /.')
    if (domain !== undefined && (typeof domain !== 'string' || !domain)) {
      throw new TypeError('A cookie domain must be a non-empty string.')
    }
    if (typeof httpOnly !== 'boolean' || typeof secure !== 'boolean') {
      throw new TypeError('Cookie httpOnly and secure must be booleans.')
    }
    if (sameSite !== 'lax' && sameSite !== 'strict' && sameSite !== 'none') {
      throw new TypeError('Cookie sameSite must be lax, strict or none.')
    }
    if (sameSite === 'none' && !secure) throw new TypeError('SameSite=None requires secure: true.')

    // Use the built-in date formatter even if a caller overrides toUTCString.
    if (attributes.expires !== undefined) attributes.expires = new Date(Date.prototype.getTime.call(attributes.expires))

    headers.append('Set-Cookie', stringifySetCookie({ ...attributes, name, value }))
  }

  return {
    get(source: CookieHeaders | { headers: CookieHeaders }) {
      const headers = 'headers' in source ? source.headers : source
      const input = headers.get('Cookie')
      return input ? parseCookie(input)[name] : undefined
    },
    set: write,
    clear(headers, overrides) {
      write(headers, '', { ...overrides, maxAge: 0, expires: new Date(0) })
    },
  }
}
