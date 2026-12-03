import type { Params } from './params'

export type PathSegment = { kind: 'static'; value: string } | { kind: 'param'; name: string } | { kind: 'splat' }

/** Decode one segment exactly once. A raw, unpaired surrogate also has no UTF-8 representation. */
function decodeSegment(text: string): string | null {
  if (/[\uD800-\uDFFF]/u.test(text)) return null

  try {
    return decodeURIComponent(text)
  } catch {
    return null
  }
}

function isDotSegment(value: string): boolean {
  return value === '.' || value === '..'
}

/**
 * Split an absolute pattern into whole segments. An empty final segment
 * preserves the slash in both the root path and patterns ending in a slash.
 * Store the decoded static value so raw and percent-encoded spellings have the same meaning.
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

  const reserved = pattern.match(/[?#\\\t\r\n]/)
  if (reserved) {
    throw new Error(`Unsupported character ${JSON.stringify(reserved[0])} in path pattern ${JSON.stringify(pattern)}.`)
  }

  const segments = pattern.slice(1).split('/')
  return segments.map((segment, index) => {
    if (segment.includes('*')) {
      if (segment !== '*' || index !== segments.length - 1) {
        throw new Error(`A splat must occupy the entire final segment in path "${pattern}".`)
      }

      return { kind: 'splat' }
    }

    if (!segment.includes(':')) {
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

    if (!/^:[A-Za-z_][A-Za-z0-9_]*$/.test(segment)) {
      throw new Error(
        `Invalid segment "${segment}" in path "${pattern}". ` +
          'Use a whole :name segment. Start the name with an ASCII letter ' +
          'or underscore, then use letters, digits, or underscores.',
      )
    }

    return { kind: 'param', name: segment.slice(1) }
  })
}

/** Only the final component may be empty, for an empty capture or a trailing slash. */
function validSplatParts(parts: string[]): boolean {
  return parts.every((part, index) => !isDotSegment(part) && (part !== '' || index === parts.length - 1))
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
    const parts = value.split('/')

    if (!validSplatParts(parts)) {
      throw new Error(
        `Invalid splat for path "${pattern}": only a final segment may be empty and dot segments are invalid.`,
      )
    }

    return parts.map((part) => encodeSegment(pattern, name, part)).join('/')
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

function encodeSegment(pattern: string, name: string, value: string): string {
  try {
    return encodeURIComponent(value)
  } catch (cause) {
    throw new URIError(`Parameter "${name}" for path "${pattern}" contains malformed Unicode.`, { cause })
  }
}

/**
 * Fill named segments with raw string values. Read only the own properties
 * named by the pattern, so callers can pass a larger parameter object.
 * Encode each decoded static value as one component. This preserves spaces through URL
 * serialization (even at the end of the path) and keeps an escaped slash inside its segment.
 * An empty splat emits the slash before it: /files/* becomes /files/, and /* becomes /.
 * A trailing slash in a nonempty splat is preserved.
 */
export function interpolatePath<Path extends string>(pattern: Path, params: Params<NoInfer<Path>>): string {
  const segments = parsePath(pattern)

  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    throw new TypeError(`Expected a parameter object for path "${pattern}".`)
  }

  const parts = segments.map((segment) => {
    if (segment.kind === 'static') return encodeURIComponent(segment.value)
    return encodeParam(pattern, segment.kind === 'splat' ? '*' : segment.name, params)
  })

  return `/${parts.join('/')}`
}

/**
 * Split the original pathname before decoding so a slash inside an encoded value remains
 * part of one segment. Preserve the final empty segment for root and trailing-slash matches.
 */
export function parsePathname(pathname: string): string[] | null {
  if (
    typeof pathname !== 'string' ||
    !pathname.startsWith('/') ||
    pathname.includes('//') ||
    /[?#\\\t\r\n]/.test(pathname)
  ) {
    return null
  }

  const parts: string[] = []
  for (const part of pathname.slice(1).split('/')) {
    const value = decodeSegment(part)

    if (value === null || isDotSegment(value)) return null

    parts.push(value)
  }
  return parts
}

/** Match a parsed pattern against the decoded segments of one complete pathname. */
export function matchPathSegments(
  segments: readonly PathSegment[],
  parts: readonly string[],
): Record<string, string> | null {
  if (segments.at(-1)?.kind !== 'splat' && parts.length !== segments.length) return null

  // An absent name must read as undefined, including names such as "constructor".
  const captures: Record<string, string> = Object.create(null)

  for (const [index, segment] of segments.entries()) {
    if (segment.kind === 'splat') {
      // Encoded and literal slashes coincide in a string splat. The joined capture must still
      // be valid input to interpolation, including when the remainder is empty.
      const capture = parts.slice(index).join('/')
      if (!validSplatParts(capture.split('/'))) return null
      captures['*'] = capture

      break
    }

    const value = parts[index]
    if (value === undefined) return null

    if (segment.kind === 'static') {
      if (value !== segment.value) return null
      continue
    }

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
  const parts = parsePathname(pathname)
  if (parts === null) return null

  // A successful match captured every name in the literal pattern.
  return matchPathSegments(segments, parts) as Params<Path> | null
}
