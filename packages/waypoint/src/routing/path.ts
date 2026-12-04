import type { Params } from './params'

/** One whole segment of a parsed pattern. Static values are stored decoded. */
export type PathSegment = { kind: 'static'; value: string } | { kind: 'param'; name: string } | { kind: 'splat' }

/** Characters outside the path grammar: query and fragment delimiters, backslashes, tabs, and line breaks. */
const reservedCharacter = /[?#\\\t\r\n]/

/**
 * Decode one segment exactly once. Return null when the segment has no UTF-8 meaning: a malformed
 * escape, an escaped invalid byte sequence, or a raw unpaired surrogate. With the `u` flag, the
 * surrogate range below matches only unpaired surrogates.
 */
function decodeSegment(text: string): string | null {
  if (/[\uD800-\uDFFF]/u.test(text)) return null

  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

/** Whether a path segment is "." or "..". */
function isDotSegment(value: string): boolean {
  return value === '.' || value === '..'
}

/**
 * A splat value is the slash-separated remainder of a path. Each component must be usable as a
 * segment, except that the final one may be empty for an empty capture or a trailing slash.
 */
function isValidSplat(components: readonly string[]): boolean {
  return components.every((component, index) => {
    const isFinal = index === components.length - 1
    return !isDotSegment(component) && (component !== '' || isFinal)
  })
}

/** Parse one segment of `pattern`. A splat is only allowed as the whole final segment. */
function parseSegment(pattern: string, segment: string, isFinal: boolean): PathSegment {
  if (segment.includes('*')) {
    if (segment !== '*' || !isFinal) {
      throw new Error(`A splat must occupy the entire final segment in path "${pattern}".`)
    }

    return { kind: 'splat' }
  }

  if (segment.includes(':')) {
    if (!/^:[A-Za-z_][A-Za-z0-9_]*$/.test(segment)) {
      throw new Error(
        `Invalid segment "${segment}" in path "${pattern}". ` +
          'Use a whole :name segment. Start the name with an ASCII letter ' +
          'or underscore, then use letters, digits, or underscores.',
      )
    }

    return { kind: 'param', name: segment.slice(1) }
  }

  const decoded = decodeSegment(segment)

  if (decoded === null) {
    throw new Error(`Invalid encoding in static segment "${segment}" in path "${pattern}".`)
  }

  // Browsers resolve whole dot segments even when either dot is written as %2E.
  if (isDotSegment(decoded)) {
    throw new Error(`Invalid dot segment "${segment}" in path "${pattern}".`)
  }

  return { kind: 'static', value: decoded }
}

/**
 * Split an absolute pattern into whole segments. An empty final segment preserves the slash in both
 * the root path and patterns ending in a slash. Static values are stored decoded, so raw and
 * percent-encoded spellings have the same meaning.
 */
export function parsePath(pattern: string): PathSegment[] {
  if (typeof pattern !== 'string') {
    throw new TypeError('A path pattern must be a string.')
  }

  if (!pattern.startsWith('/')) {
    throw new Error(`Expected an absolute path pattern, received "${pattern}".`)
  }

  if (pattern.includes('//')) {
    throw new Error(`Empty segments ("//") are invalid in path "${pattern}".`)
  }

  const reserved = pattern.match(reservedCharacter)
  if (reserved) {
    throw new Error(`Unsupported character ${JSON.stringify(reserved[0])} in path pattern ${JSON.stringify(pattern)}.`)
  }

  const segments = pattern.slice(1).split('/')
  const lastIndex = segments.length - 1

  return segments.map((segment, index) => parseSegment(pattern, segment, index === lastIndex))
}

/** Percent-encode one segment. A lone surrogate has no UTF-8 encoding, so encodeURIComponent throws. */
function encodeSegment(pattern: string, name: string, value: string): string {
  try {
    return encodeURIComponent(value)
  } catch (cause) {
    throw new URIError(`Parameter "${name}" for path "${pattern}" contains malformed Unicode.`, { cause })
  }
}

/** Encode a named value as one segment, or each slash-delimited component of a splat separately. */
function encodeParam(pattern: string, name: string, params: Record<string, unknown>): string {
  if (!Object.hasOwn(params, name)) {
    throw new Error(`Missing parameter "${name}" for path "${pattern}".`)
  }

  const value = params[name]
  if (typeof value !== 'string') {
    throw new TypeError(`Parameter "${name}" for path "${pattern}" must be a string.`)
  }

  if (name === '*') {
    const components = value.split('/')

    if (!isValidSplat(components)) {
      throw new Error(
        `Invalid splat for path "${pattern}": only a final segment may be empty and dot segments are invalid.`,
      )
    }

    return components.map((component) => encodeSegment(pattern, name, component)).join('/')
  }

  if (value === '') {
    throw new TypeError(`Parameter "${name}" for path "${pattern}" must be a non-empty string.`)
  }

  // URL parsers resolve dot segments even when their dots are percent-encoded.
  if (isDotSegment(value)) {
    throw new Error(`Parameter "${name}" for path "${pattern}" cannot be a dot segment ("${value}").`)
  }

  return encodeSegment(pattern, name, value)
}

/**
 * Fill named segments with raw string values. Only the own properties named by the pattern are
 * read, so callers can pass a larger parameter object.
 *
 * Each decoded static value is encoded as one component. This preserves spaces through URL
 * serialization (even at the end of the path) and keeps an escaped slash inside its segment.
 * An empty splat keeps the slash before it: /files/* becomes /files/, and /* becomes /.
 * A trailing slash in a nonempty splat is preserved.
 */
export function interpolatePath<Path extends string>(pattern: Path, params: Params<NoInfer<Path>>): string {
  const segments = parsePath(pattern)

  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    throw new TypeError(`Expected a parameter object for path "${pattern}".`)
  }

  const encodedSegments = segments.map((segment) => {
    if (segment.kind === 'static') return encodeURIComponent(segment.value)

    const name = segment.kind === 'splat' ? '*' : segment.name
    return encodeParam(pattern, name, params)
  })

  return `/${encodedSegments.join('/')}`
}

/**
 * Split a pathname into decoded segments, or return null when it is not a valid absolute path.
 * Splitting before decoding keeps an encoded slash inside its segment. The final empty segment of
 * the root path and of a trailing slash is preserved.
 */
export function parsePathname(pathname: string): string[] | null {
  if (typeof pathname !== 'string' || !pathname.startsWith('/')) return null
  if (pathname.includes('//') || reservedCharacter.test(pathname)) return null

  const decodedSegments: string[] = []

  for (const segment of pathname.slice(1).split('/')) {
    const decoded = decodeSegment(segment)
    if (decoded === null || isDotSegment(decoded)) return null

    decodedSegments.push(decoded)
  }

  return decodedSegments
}

/** Match a parsed pattern against the decoded segments of one complete pathname. */
export function matchPathSegments(
  segments: readonly PathSegment[],
  pathnameSegments: readonly string[],
): Record<string, string> | null {
  const endsWithSplat = segments.at(-1)?.kind === 'splat'
  if (!endsWithSplat && pathnameSegments.length !== segments.length) return null

  // An absent name must read as undefined, including names such as "constructor".
  const captures: Record<string, string> = Object.create(null)

  for (const [index, segment] of segments.entries()) {
    if (segment.kind === 'splat') {
      // Joining the remaining decoded segments makes an encoded slash look like a separator.
      // Accept only a capture that interpolation would also accept, including an empty one.
      const capture = pathnameSegments.slice(index).join('/')
      if (!isValidSplat(capture.split('/'))) return null

      captures['*'] = capture
      break
    }

    const value = pathnameSegments[index]
    if (value === undefined) return null

    if (segment.kind === 'static') {
      if (value !== segment.value) return null
      continue
    }

    // A named parameter never captures an empty segment, and a repeated name must capture the same value.
    if (value === '') return null

    const previous = captures[segment.name]
    if (previous !== undefined && previous !== value) return null

    captures[segment.name] = value
  }

  return captures
}

/**
 * Match one complete pathname, including its trailing slash. Compare decoded strings exactly,
 * preserving case and distinct Unicode code points. With a terminal splat, both the bare prefix
 * and the prefix with a trailing slash capture ''. Invalid patterns throw, while malformed
 * pathnames and mismatches return null.
 */
export function matchPath<Path extends string>(pattern: Path, pathname: string): Params<Path> | null {
  const segments = parsePath(pattern)
  const pathnameSegments = parsePathname(pathname)
  if (pathnameSegments === null) return null

  // A successful match captured every name in the literal pattern.
  return matchPathSegments(segments, pathnameSegments) as Params<Path> | null
}
