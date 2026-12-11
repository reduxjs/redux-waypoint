import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { ParsedInputs, RawParams, RawSearch } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule } from './module-binding'

/** Return HTTP 400 for a malformed query field or inputs that fail a route schema. */
export class InvalidRouteInput extends Error {}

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

  const input = copyRawInput(raw)
  const result = await schema['~standard'].validate(input)
  if (result.issues) throw new InvalidRouteInput()

  return result
}

/** Shared by every occurrence of this file in one destination. Its selector reads above the first occurrence. */
export interface MatchedModule {
  file: string
  binding: BoundModule
  inputs: ParsedInputs
  firstDepth: number
}

/** Validate each file once. Start its validators immediately, and keep files in first-match order. */
export async function resolveRouteModules(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  raw: { params: RawParams; search: RawSearch },
  reportFailure: (error: unknown, file: string) => void,
): Promise<ReadonlyMap<string, MatchedModule>> {
  const pending = new Map<string, Promise<MatchedModule>>()

  for (const [depth, { file }] of chain.entries()) {
    if (!pending.has(file)) pending.set(file, resolveModule(file, depth))
  }

  const modules = await Promise.all(pending.values())
  return new Map(modules.map((module) => [module.file, module]))

  async function resolveModule(file: string, firstDepth: number): Promise<MatchedModule> {
    const binding = bindings.get(file)!
    let inputs: ParsedInputs = raw

    if (binding.params !== undefined || binding.search !== undefined) {
      try {
        const [params, search] = await Promise.all([
          validateInput(binding.params, raw.params),
          validateInput(binding.search, raw.search),
        ])
        inputs = { params: params.value, search: search.value }
      } catch (error) {
        if (!(error instanceof InvalidRouteInput)) reportFailure(error, file)
        throw error
      }
    }

    return { file, binding, inputs, firstDepth }
  }
}
