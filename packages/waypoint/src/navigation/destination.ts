import type { Params } from '../routing/params'
import type { RegisteredPattern } from '../routing/registration'

import { interpolatePath } from '../routing/path'

/** The current URL and the matched route's base paths for resolving relative links. */
export interface RouteLocation {
  pathname: string
  search: string
  /** Concrete, encoded URL bases of the path-contributing ancestors through this node. */
  bases: readonly string[]
}

/** Keep the whole string if it has no delimiter. */
type Before<Text extends string, Delimiter extends string> = Text extends `${infer Prefix}${Delimiter}${string}`
  ? Prefix
  : Text

type Pathname<To extends string> = Before<Before<To, '#'>, '?'>

/** Match the segment-start markers that select interpolation in destinationHref. A protocol-relative URL is external. */
type TemplatePath = `/${':' | '*'}${string}` | `/${string}/${':' | '*'}${string}`
type RouteParams<Path extends string> = Path extends `//${string}`
  ? undefined
  : Path extends TemplatePath
    ? Params<Path>
    : undefined

/** Keep literal completions alongside arbitrary concrete URL strings. */
type DestinationString = `/${string}` extends RegisteredPattern ? string : RegisteredPattern | (string & {})

/** Only absolute templates require registration. Concrete URLs and relative links pass through unchanged. */
type CheckedDestination<To extends string, Path extends string> = [RouteParams<Path>] extends [never]
  ? `Invalid route template "${Path}". Use whole parameter segments like :userId and a whole final * for a splat.`
  : RouteParams<Path> extends undefined
    ? To
    : Path extends RegisteredPattern
      ? To
      : `Unknown route template "${Path}". Use the full pattern from defineRoutes.`

/** Suggest registered patterns before inference, then check each literal in a union separately. */
export type Destination<To extends string> = string extends To
  ? DestinationString
  : To extends unknown
    ? CheckedDestination<To, Pathname<To>>
    : never

type Search = Readonly<Record<string, string | number | boolean>>

/**
 * One params object has to fill every possible template. Inferring a common argument for a union of functions
 * intersects their parameter types. Concrete destinations contribute `undefined` and add no requirements.
 */
type ParamsForAll<Fields> = (Fields extends undefined ? never : (params: Fields) => void) extends (
  params: infer All extends Record<string, string>,
) => void
  ? All
  : never

/** Only absolute path templates declare parameters. Relative paths use the declaring route's concrete URL. */
export type PathParams<To extends string> = string extends To
  ? { params?: Record<string, string> }
  : [RouteParams<Pathname<To>>] extends [undefined]
    ? { params?: never }
    : { params: ParamsForAll<RouteParams<Pathname<To>>> }

export type PathOptions<To extends string> = { search?: Search } & PathParams<To>

export type NavigationOptions = {
  replace?: boolean

  /**
   * For Flight navigation, true scrolls to the fragment or page start and false keeps the reading position.
   * The default preserves scroll for a query-only change. Back and Forward restore their own saved positions.
   */
  scroll?: boolean
}

export type DestinationOptions<To extends string> = NavigationOptions & PathOptions<To>

/**
 * Navigate relative to the route that called the hook. Options are required when the destination has path
 * parameters.
 */
export type Navigate = <const To extends string>(
  to: Destination<To>,
  ...options: {} extends DestinationOptions<NoInfer<To>>
    ? [options?: DestinationOptions<NoInfer<To>>]
    : [options: DestinationOptions<NoInfer<To>>]
) => void

const root: RouteLocation = { pathname: '/', search: '', bases: [] }

/** Keep the delimiter at the start of the suffix so callers can put the URL back together. */
function splitAtFirst(text: string, delimiter: string): [before: string, rest: string] {
  const index = text.indexOf(delimiter)
  return index < 0 ? [text, ''] : [text.slice(0, index), text.slice(index)]
}

/**
 * Start at the declaring route. Each leading `..` goes up one route that contributed to the URL. A leading `.`
 * stays at the same route. Stop at the site root when there are no more parents.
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

/** Encode search keys and values separately. Passing an empty object clears the query string. */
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
  // Reject whitespace at either end, control characters, and backslashes because URL parsers can discard or
  // reinterpret them. Also reject schemes that can execute script or embed data.
  if (to !== to.trim() || /[\\\p{Cc}]/u.test(to) || /^(?:javascript|vbscript|data):/i.test(to)) {
    throw new TypeError('Unsupported navigation URL.')
  }

  // URLs with a scheme or a `//` prefix already specify their destination. Leave them as written.
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(to)) return to

  const [beforeHash, hash] = splitAtFirst(to, '#')
  const [path, query] = splitAtFirst(beforeHash, '?')

  let pathname = path
  let search = query

  if (path === '') {
    // A query-only or fragment-only link stays on the current pathname. A fragment without a new query keeps the
    // current one.
    pathname = location.pathname
    if (query === '') search = location.search
  } else if (path.startsWith('/')) {
    // Only the pathname selects interpolation. A caller with a dynamic destination can pass params for either kind.
    if (/\/(?:\*|:)/.test(path)) pathname = interpolatePath(path, options.params ?? {})
  } else {
    pathname = resolveRelativePath(path, location.bases)
  }

  if (options.search) search = serializeSearch(options.search)

  return pathname + search + hash
}
