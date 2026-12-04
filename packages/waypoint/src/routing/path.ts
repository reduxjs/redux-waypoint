import type { Params } from './params'

/** Store static text in its decoded form so equivalent URL spellings match. */
export type PathSegment = { kind: 'static'; value: string } | { kind: 'param'; name: string } | { kind: 'splat' }

/** These characters can't appear literally in a pathname or pattern. */
const reservedCharacter = /[?#\\\t\r\n]/

/**
 * Decode each segment once. Return `null` for malformed percent escapes, invalid UTF-8, or an unpaired surrogate
 * in the original text. The Unicode regex flag lets a valid surrogate pair pass.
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
 * A splat can be empty or end with a slash. Interior segments must be nonempty and no segment can be `.` or
 * `..`.
 */
function isValidSplat(components: readonly string[]): boolean {
  return components.every((component, index) => {
    const isFinal = index === components.length - 1
    return !isDotSegment(component) && (component !== '' || isFinal)
  })
}

/** Treat `*` as a splat only when it's the entire final segment. */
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
 * Split before decoding, so `café` and `caf%C3%A9` match the same static segment and `%2F` stays within a
 * segment. Keep the final empty segment for `/` and for paths with a trailing slash.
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

/** Report which parameter has invalid Unicode if `encodeURIComponent` encounters a lone surrogate. */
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
 * Build a pathname from the pattern and raw param values. Read only the object's own properties that the pattern
 * names. Encode each static segment separately so spaces survive URL serialization and `%2F` stays inside its
 * segment.
 *
 * An empty splat gives `/files/` for `/files/*` and `/` for `/*`. A nonempty splat keeps its trailing slash if
 * it has one.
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
 * Split on literal slashes before decoding so `%2F` can be part of a parameter. Keep the final empty segment in
 * `/` and paths ending in `/`. Return `null` for an invalid pathname.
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
      // Once joined, `a%2Fb` and `a/b` give the same splat value. Accept that value only if interpolation could
      // use it again.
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

    // Named params need a value. If a name appears twice, both segments must decode to the same string.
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
