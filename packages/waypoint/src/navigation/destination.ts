import type { Params } from '../routing/params'

import { interpolatePath } from '../routing/path'

/** Concrete, encoded URL bases of the path-contributing ancestors through this node. */
export interface RouteLocation {
  pathname: string
  search: string
  bases: readonly string[]
}

type Before<Text extends string, Delimiter extends string> = Text extends `${infer Prefix}${Delimiter}${string}`
  ? Prefix
  : Text

type Pathname<To extends string> = Before<Before<To, '#'>, '?'>
type RouteParams<Path extends string> = Path extends `//${string}`
  ? never
  : Path extends `/${string}`
    ? Params<Path>
    : never

type Search = Readonly<Record<string, string | number | boolean>>
type Options = { search?: Search; replace?: boolean }

/** Only absolute path templates declare parameters. Relative paths use the declaring route's concrete URL. */
export type DestinationOptions<To extends string> = Options &
  (string extends To
    ? { params?: Record<string, string> }
    : [RouteParams<Pathname<To>>] extends [Record<string, never>]
      ? { params?: never }
      : { params: RouteParams<Pathname<To>> })

export type Navigate = <const To extends string>(
  to: To,
  ...options: {} extends DestinationOptions<NoInfer<To>>
    ? [options?: DestinationOptions<NoInfer<To>>]
    : [options: DestinationOptions<NoInfer<To>>]
) => void

const root: RouteLocation = { pathname: '/', search: '', bases: [] }

/**
 * Relative paths start at the declaring route, including in a persistent layout. Each leading
 * ".." consumes one path-contributing route. A query or fragment refers to the whole current URL.
 * Always emit a concrete href so the browser can follow the same link before hydration.
 */
export function destinationHref(
  to: string,
  options: { params?: Record<string, string> | undefined; search?: Search | undefined },
  location: RouteLocation = root,
): string {
  if (to !== to.trim() || /[\\\p{Cc}]/u.test(to) || /^(?:javascript|vbscript|data):/i.test(to)) {
    throw new TypeError('Unsupported navigation URL.')
  }

  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(to)) return to

  const hashAt = to.indexOf('#')
  const hash = hashAt < 0 ? '' : to.slice(hashAt)
  const beforeHash = hashAt < 0 ? to : to.slice(0, hashAt)

  const queryAt = beforeHash.indexOf('?')
  let path = queryAt < 0 ? beforeHash : beforeHash.slice(0, queryAt)
  let search = queryAt < 0 ? '' : beforeHash.slice(queryAt)

  if (!path) {
    path = location.pathname
    if (queryAt < 0) search = location.search
  } else if (path.startsWith('/')) {
    if (options.params || /\/(?:\*|:)/.test(path)) path = interpolatePath(path, options.params ?? {})
  } else {
    if (path.includes('//')) throw new TypeError('A relative destination cannot contain empty path segments.')

    let level = location.bases.length
    const parts = path.split('/')

    while (parts[0] === '.' || parts[0] === '..') {
      if (parts.shift() === '..') level = Math.max(0, level - 1)
    }

    const base = location.bases[level - 1] ?? '/'
    const suffix = parts.join('/')

    path = suffix ? `${base.replace(/\/$/, '')}/${suffix}` : base
  }

  if (options.search) {
    const fields = Object.entries(options.search).map(
      ([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
    )

    search = fields.length ? `?${fields.join('&')}` : ''
  }

  return path + search + hash
}
