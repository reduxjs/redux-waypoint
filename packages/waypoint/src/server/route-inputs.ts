import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { ParsedInputs, RawParams, RawSearch } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule } from './module-binding'

export class InvalidRouteInput extends Error {}

type MatchedSchemas = {
  file: string
  params: StandardSchemaV1 | undefined
  search: StandardSchemaV1 | undefined
}

/** Form decoding with strict percent/UTF-8 validation. A bare key has an empty value. */
function decodeFormField(field: string) {
  try {
    return decodeURIComponent(field.replaceAll('+', ' '))
  } catch {
    throw new InvalidRouteInput()
  }
}

function readSearch(query: string): RawSearch {
  const fields: Record<string, string | string[]> = Object.create(null)

  for (const pair of query.slice(1).split('&')) {
    if (!pair) continue

    const equals = pair.indexOf('=')
    const name = decodeFormField(equals < 0 ? pair : pair.slice(0, equals))
    const value = decodeFormField(equals < 0 ? '' : pair.slice(equals + 1))
    const previous = fields[name]

    if (previous === undefined) fields[name] = value
    else if (Array.isArray(previous)) previous.push(value)
    else fields[name] = [previous, value]
  }

  return fields
}

/** Give each validator its own input in case it coerces or deletes fields in place. */
async function validate(schema: StandardSchemaV1 | undefined, raw: RawSearch) {
  if (schema === undefined) return { value: raw }
  const standard = schema['~standard']
  if (standard?.version !== 1 || typeof standard.validate !== 'function') {
    throw new TypeError('Expected a Standard Schema V1 route input validator.')
  }

  const input: Record<string, string | readonly string[] | undefined> = Object.create(null)
  for (const [key, value] of Object.entries(raw)) {
    input[key] = Array.isArray(value) ? [...value] : value
  }

  const result = await standard.validate(input)
  if (result.issues) throw new InvalidRouteInput()
  return result
}

export function resolveRouteInputs(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  params: RawParams,
  query: string,
): Map<string, ParsedInputs> | Promise<Map<string, ParsedInputs>> {
  const raw = { params, search: readSearch(query) }
  const byFile = new Map<string, ParsedInputs>()
  const validators: MatchedSchemas[] = []

  // Collect the schema exports before starting validation. Schema-free matches stay synchronous.
  for (const { file } of chain) {
    if (byFile.has(file)) continue
    byFile.set(file, raw)

    const { params, search } = bindings.get(file)!
    if (params !== undefined || search !== undefined) validators.push({ file, params, search })
  }

  if (!validators.length) return byFile

  return Promise.all(
    validators.map(async (schemas) => {
      const [params, search] = await Promise.all([
        validate(schemas.params, raw.params),
        validate(schemas.search, raw.search),
      ])
      byFile.set(schemas.file, { params: params.value, search: search.value })
    }),
  ).then(() => byFile)
}
