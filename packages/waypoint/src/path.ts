import type { Params } from './params'

type PathSegment = { kind: 'static'; value: string } | { kind: 'param'; name: string }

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
function parsePath(pattern: string): PathSegment[] {
  if (typeof pattern !== 'string') {
    throw new TypeError('A path pattern must be a string.')
  }

  if (!pattern.startsWith('/')) {
    throw new Error(`Expected an absolute path pattern, received "${pattern}".`)
  }

  if (pattern.includes('//')) {
    throw new Error(`Empty segments ("//") are invalid in path "${pattern}".`)
  }

  const reserved = pattern.match(/[?#*\\\t\r\n]/)
  if (reserved) {
    throw new Error(`Unsupported character ${JSON.stringify(reserved[0])} in path pattern ${JSON.stringify(pattern)}.`)
  }

  const segments = pattern.slice(1).split('/')
  return segments.map((segment) => {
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

/** Encode raw text as one segment so a value cannot change the path's shape. */
function encodeParam(pattern: string, name: string, params: Record<string, unknown>): string {
  if (!Object.hasOwn(params, name)) {
    throw new Error(`Missing parameter "${name}" for path "${pattern}".`)
  }

  const value = params[name]
  if (typeof value !== 'string' || value === '') {
    throw new TypeError(`Parameter "${name}" for path "${pattern}" must be a non-empty string.`)
  }

  // URL parsers resolve dot segments even when their dots are percent-encoded.
  if (isDotSegment(value)) {
    throw new Error(`Parameter "${name}" for path "${pattern}" cannot be a dot segment ("${value}").`)
  }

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
 */
export function interpolatePath<Path extends string>(pattern: Path, params: Params<NoInfer<Path>>): string {
  const segments = parsePath(pattern)

  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    throw new TypeError(`Expected a parameter object for path "${pattern}".`)
  }

  const parts = segments.map((segment) => {
    if (segment.kind === 'static') return encodeURIComponent(segment.value)
    return encodeParam(pattern, segment.name, params)
  })

  return `/${parts.join('/')}`
}

/**
 * Match one complete pathname, including its trailing slash. Split before decoding each segment
 * once. Compare decoded strings exactly, preserving case and distinct Unicode code points.
 * Invalid patterns throw, while malformed pathnames and mismatches return null.
 */
export function matchPath<Path extends string>(pattern: Path, pathname: string): Params<Path> | null {
  const segments = parsePath(pattern)

  if (typeof pathname !== 'string' || !pathname.startsWith('/') || /[?#\\\t\r\n]/.test(pathname)) return null

  const parts = pathname.slice(1).split('/')
  if (parts.length !== segments.length) return null

  const captures = new Map<string, string>()

  for (const [index, segment] of segments.entries()) {
    const part = parts[index]
    if (part === undefined) return null

    const value = decodeSegment(part)
    if (value === null) return null

    if (segment.kind === 'static') {
      if (value !== segment.value) return null
      continue
    }

    if (value === '' || isDotSegment(value)) return null

    const previous = captures.get(segment.name)
    if (previous !== undefined && previous !== value) return null
    captures.set(segment.name, value)
  }

  // Every required name was captured. fromEntries creates own properties even for "__proto__".
  return Object.fromEntries(captures) as Params<Path>
}
