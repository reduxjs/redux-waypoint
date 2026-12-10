import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { ParsedInputs, RawParams, RawSearch } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule } from './module-binding'

/** Return HTTP 400 for a malformed query field or inputs that fail a route schema. */
export class InvalidRouteInput extends Error {}

type FileSchemas = {
  file: string
  params: StandardSchemaV1 | undefined
  search: StandardSchemaV1 | undefined
}

/** Decode `+` as a space and reject malformed percent escapes or UTF-8. */
function decodeFormField(field: string) {
  try {
    return decodeURIComponent(field.replaceAll('+', ' '))
  } catch {
    throw new InvalidRouteInput()
  }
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

/**
 * A validator may change or delete fields. Copy the values, including repeated query values, so other routes
 * still see the original inputs.
 */
function copyRawInput(raw: RawSearch) {
  const input: Record<string, string | readonly string[] | undefined> = Object.create(null)

  for (const [key, value] of Object.entries(raw)) {
    input[key] = Array.isArray(value) ? [...value] : value
  }

  return input
}

/** Run the schema for this input if present. Otherwise use the raw value. */
async function validateInput(schema: StandardSchemaV1 | undefined, raw: RawSearch) {
  if (schema === undefined) return { value: raw }

  const standard = schema['~standard']
  if (standard?.version !== 1 || typeof standard.validate !== 'function') {
    throw new TypeError('Expected a Standard Schema V1 route input validator.')
  }

  const input = copyRawInput(raw)
  const result = await standard.validate(input)
  if (result.issues) throw new InvalidRouteInput()

  return result
}

/**
 * Validate each matched file's params and search against its own schemas. Files without schemas get the raw
 * inputs. If no file needs validation, return the map synchronously.
 */
export function resolveRouteInputs(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  raw: { params: RawParams; search: RawSearch },
  reportFailure: (error: unknown, file: string) => void,
): Map<string, ParsedInputs> | Promise<Map<string, ParsedInputs>> {
  const inputsByFile = new Map<string, ParsedInputs>()
  const schemasToValidate: FileSchemas[] = []

  // A file can occur more than once in the matched chain. Validate it only once.
  for (const { file } of chain) {
    if (inputsByFile.has(file)) continue
    inputsByFile.set(file, raw)

    const { params, search } = bindings.get(file)!
    if (params !== undefined || search !== undefined) schemasToValidate.push({ file, params, search })
  }

  if (!schemasToValidate.length) return inputsByFile

  const validations = schemasToValidate.map(async ({ file, params, search }) => {
    try {
      const [parsedParams, parsedSearch] = await Promise.all([
        validateInput(params, raw.params),
        validateInput(search, raw.search),
      ])

      inputsByFile.set(file, { params: parsedParams.value, search: parsedSearch.value })
    } catch (error) {
      if (!(error instanceof InvalidRouteInput)) reportFailure(error, file)
      throw error
    }
  })

  return Promise.all(validations).then(() => inputsByFile)
}
