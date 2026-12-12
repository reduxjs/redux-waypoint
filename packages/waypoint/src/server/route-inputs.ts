import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { InputSchemas, ParsedInputs, RawParams, RawSearch } from '../modules/module-types'
import type { RouteMatch } from '../routing/match-routes'
import type { BoundModule } from './module-binding'

type SchemaRejection = {
  file: string
  name: keyof InputSchemas
  schema: StandardSchemaV1
  issues: readonly StandardSchemaV1.Issue[]
}

/** Standard Schema doesn't enumerate fields. These object schemas expose their declarations without another parse. */
function declaredFields(schema: StandardSchemaV1) {
  const { vendor } = schema['~standard']
  let fields: unknown
  if (vendor === 'zod' && 'shape' in schema) fields = schema.shape
  else if (vendor === 'valibot' && 'entries' in schema) fields = schema.entries

  return fields && typeof fields === 'object' ? fields : {}
}

/**
 * An issue path can contain a value or an arbitrary query key, even when it looks like an identifier. Only name
 * top-level fields we can verify independently. The matcher gets its keys from the pattern, unlike the query parser.
 */
function describeRejection({ file, name, schema, issues }: SchemaRejection, params: RawParams) {
  const failure = `The ${name} schema in "${file}" failed`
  const fields = new Set<string>()
  let missingParam = false

  try {
    const declared = declaredFields(schema)
    for (const { path } of issues) {
      if (!path?.length) continue

      const first = path[0]
      const key = typeof first === 'object' ? first?.key : first
      if (typeof key !== 'string' || (key !== '*' && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))) continue

      const captured = name === 'params' && Object.hasOwn(params, key)
      if (!captured && !Object.hasOwn(declared, key)) continue

      fields.add(key === '*' ? `${name}["*"]` : `${name}.${key}`)
      if (name === 'params' && !captured && path.length === 1) missingParam = true
    }
  } catch {
    // Optional schema metadata or issue getters must never turn an ordinary rejection into a 500.
    return `${failure}.`
  }

  const location = fields.size ? ` at ${[...fields].join(', ')}` : ''
  const hint = missingParam ? ' Check that the params schema uses the parameter names in the route pattern.' : ''
  return `${failure}${location}.${hint}`
}

/** Query decoding fails before a module runs. Keep validator issues private until the request selects its 400. */
export class InvalidRouteInput extends Error {
  readonly #rejection: SchemaRejection | undefined

  constructor(rejection?: SchemaRejection) {
    super()
    this.#rejection = rejection
  }

  warn(match: RouteMatch) {
    const pattern = match.chain.at(-1)!.pattern
    const reason = this.#rejection ? describeRejection(this.#rejection, match.params) : 'Malformed query encoding.'
    console.warn(`[Waypoint] Route "${pattern}" rejected a request (400). ${reason}`)
  }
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

/** Validate params and search together. A file without schemas receives the original raw inputs. */
export async function parseRouteInputs(
  file: string,
  binding: BoundModule,
  raw: { params: RawParams; search: RawSearch },
): Promise<ParsedInputs> {
  if (binding.params === undefined && binding.search === undefined) return raw

  const [params, search] = await Promise.all([validateInput('params'), validateInput('search')])
  return { params: params.value, search: search.value }

  async function validateInput(name: keyof InputSchemas) {
    const schema = binding[name]
    if (schema === undefined) return { value: raw[name] }

    const input = copyRawInput(raw[name])
    const result = await schema['~standard'].validate(input)
    const { issues } = result
    if (issues) throw new InvalidRouteInput({ file, name, schema, issues })

    return result
  }
}
