import type { RawSearch } from '../modules/module-types'

/** Decode `+` as a space. decodeURIComponent rejects malformed percent escapes and UTF-8. */
function decodeFormField(field: string) {
  return decodeURIComponent(field.replaceAll('+', ' '))
}

/**
 * Parse query fields into an object with no prototype. For example, `?tag=a&tag=b&draft` gives `tag: ['a', 'b']`
 * and `draft: ''`.
 */
export function readSearch(query: string): RawSearch {
  const fields: Record<string, string | string[]> = Object.create(null)

  for (const pair of query.slice(1).split('&')) {
    if (!pair) continue

    const separator = pair.indexOf('=')
    const hasValue = separator >= 0
    const name = decodeFormField(hasValue ? pair.slice(0, separator) : pair)
    const value = decodeFormField(hasValue ? pair.slice(separator + 1) : '')

    const previous = fields[name]
    if (previous === undefined) fields[name] = value
    else if (Array.isArray(previous)) previous.push(value)
    else fields[name] = [previous, value]
  }

  return fields
}
