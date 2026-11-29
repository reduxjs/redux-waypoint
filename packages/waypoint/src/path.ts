import type { Params } from './params'

type PathSegment = { kind: 'static'; text: string } | { kind: 'param'; name: string }

/**
 * Split an absolute pattern into whole segments. An empty final segment
 * preserves the slash in both the root path and patterns ending in a slash.
 * Keep these syntax rules in step with Params.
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
    // Browsers resolve whole dot segments even when either dot is written as %2E.
    if (/^(?:\.|%2e){1,2}$/i.test(segment)) {
      throw new Error(`Invalid dot segment "${segment}" in path "${pattern}".`)
    }

    if (!segment.includes(':')) {
      return { kind: 'static', text: segment }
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
  if (value === '.' || value === '..') {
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
 * Static text is copied verbatim, including existing percent escapes.
 */
export function interpolatePath<Path extends string>(pattern: Path, params: Params<NoInfer<Path>>): string {
  const segments = parsePath(pattern)

  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    throw new TypeError(`Expected a parameter object for path "${pattern}".`)
  }

  const parts = segments.map((segment) => {
    if (segment.kind === 'static') return segment.text
    return encodeParam(pattern, segment.name, params)
  })

  return `/${parts.join('/')}`
}
