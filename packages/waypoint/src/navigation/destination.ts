import type { Params } from '../routing/params'

import { interpolatePath } from '../routing/path'

/** The current URL as seen by one rendered route, used to resolve that route's relative destinations. */
export interface RouteLocation {
  pathname: string
  search: string
  /** Concrete, encoded URL bases of the path-contributing ancestors through this node. */
  bases: readonly string[]
}

/** The text before the first delimiter, or all of it when the delimiter is absent. */
type Before<Text extends string, Delimiter extends string> = Text extends `${infer Prefix}${Delimiter}${string}`
  ? Prefix
  : Text

/** The path of a destination, without its query or fragment. */
type Pathname<To extends string> = Before<Before<To, '#'>, '?'>

/** Parameters declared by an absolute path template. Relative and protocol-relative paths declare none. */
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

/** Navigate from the declaring route. Options may be omitted unless the destination requires parameters. */
export type Navigate = <const To extends string>(
  to: To,
  ...options: {} extends DestinationOptions<NoInfer<To>>
    ? [options?: DestinationOptions<NoInfer<To>>]
    : [options: DestinationOptions<NoInfer<To>>]
) => void

const root: RouteLocation = { pathname: '/', search: '', bases: [] }

/** Split text at the first delimiter. The second part starts with the delimiter, or is empty without one. */
function splitAtFirst(text: string, delimiter: string): [before: string, rest: string] {
  const index = text.indexOf(delimiter)
  return index < 0 ? [text, ''] : [text.slice(0, index), text.slice(index)]
}

/**
 * Resolve a relative path against the URL bases of the declaring route. Each leading ".." moves up
 * one path-contributing route, and a leading "." stays in place. Moving above the outermost route
 * resolves from the site root.
 */
function resolveRelativePath(path: string, bases: readonly string[]): string {
  if (path.includes('//')) throw new TypeError('A relative destination cannot contain empty path segments.')

  let depth = bases.length
  const segments = path.split('/')

  while (segments[0] === '.' || segments[0] === '..') {
    const leading = segments.shift()
    if (leading === '..') depth = Math.max(0, depth - 1)
  }

  const base = bases[depth - 1] ?? '/'
  const suffix = segments.join('/')

  return suffix ? `${base.replace(/\/$/, '')}/${suffix}` : base
}

/** Encode each search field as a query parameter. An empty object clears the query. */
function serializeSearch(search: Search): string {
  const fields = Object.entries(search).map(
    ([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`,
  )

  return fields.length ? `?${fields.join('&')}` : ''
}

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
  // URL parsers silently strip or reinterpret surrounding whitespace, control characters, and backslashes,
  // so a link containing them may not lead where it appears to. Script-capable schemes are never followed.
  if (to !== to.trim() || /[\\\p{Cc}]/u.test(to) || /^(?:javascript|vbscript|data):/i.test(to)) {
    throw new TypeError('Unsupported navigation URL.')
  }

  // A URL with its own scheme, or a protocol-relative URL, leaves the application and is used as written.
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(to)) return to

  const [beforeHash, hash] = splitAtFirst(to, '#')
  const [path, query] = splitAtFirst(beforeHash, '?')

  let pathname = path
  let search = query

  if (path === '') {
    // A bare query or fragment stays on the current pathname. Without a query of its own, it keeps the current one.
    pathname = location.pathname
    if (query === '') search = location.search
  } else if (path.startsWith('/')) {
    // A template is interpolated even without params, so a missing parameter throws instead of linking to ":id".
    if (options.params || /\/(?:\*|:)/.test(path)) pathname = interpolatePath(path, options.params ?? {})
  } else {
    pathname = resolveRelativePath(path, location.bases)
  }

  if (options.search) search = serializeSearch(options.search)

  return pathname + search + hash
}
