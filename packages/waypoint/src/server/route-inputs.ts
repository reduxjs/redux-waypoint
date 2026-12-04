import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { ParsedInputs, RawParams, RawSearch } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule } from './module-binding'

/** An undecodable search field, or route inputs that a schema rejects. The request handler responds with 400. */
export class InvalidRouteInput extends Error {}

/** The schema exports of one matched file that declares at least one schema. */
type FileSchemas = {
  file: string
  params: StandardSchemaV1 | undefined
  search: StandardSchemaV1 | undefined
}

/** Form decoding with strict percent/UTF-8 validation. */
function decodeFormField(field: string) {
  try {
    return decodeURIComponent(field.replaceAll('+', ' '))
  } catch {
    throw new InvalidRouteInput()
  }
}

/**
 * Read a URL search string into a prototype-free record. A bare key has an empty value,
 * and a repeated key collects its values into an array.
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

/** Give each validator its own copy of the raw input, in case it coerces or deletes fields in place. */
function copyRawInput(raw: RawSearch) {
  const input: Record<string, string | readonly string[] | undefined> = Object.create(null)

  for (const [key, value] of Object.entries(raw)) {
    input[key] = Array.isArray(value) ? [...value] : value
  }

  return input
}

/** Validate raw params or search with a Standard Schema, passing them through when there is none. */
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
 * Resolve the inputs each matched file receives. Files without schemas receive the raw inputs,
 * and when no file declares a schema the result is returned synchronously.
 */
export function resolveRouteInputs(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  raw: { params: RawParams; search: RawSearch },
): Map<string, ParsedInputs> | Promise<Map<string, ParsedInputs>> {
  const inputsByFile = new Map<string, ParsedInputs>()
  const schemasToValidate: FileSchemas[] = []

  // Collect every file's schema exports before starting any validation.
  for (const { file } of chain) {
    if (inputsByFile.has(file)) continue
    inputsByFile.set(file, raw)

    const { params, search } = bindings.get(file)!
    if (params !== undefined || search !== undefined) schemasToValidate.push({ file, params, search })
  }

  if (!schemasToValidate.length) return inputsByFile

  const validations = schemasToValidate.map(async ({ file, params, search }) => {
    const [parsedParams, parsedSearch] = await Promise.all([
      validateInput(params, raw.params),
      validateInput(search, raw.search),
    ])

    inputsByFile.set(file, { params: parsedParams.value, search: parsedSearch.value })
  })

  return Promise.all(validations).then(() => inputsByFile)
}
