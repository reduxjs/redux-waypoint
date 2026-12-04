/** Check the declared fields structurally so ordinary interfaces need no index
 * signature. Optional object fields may be omitted. Array elements must have a value.
 * Plain prototypes, finite numbers and cycles can only be checked at runtime.
 */
type InputValue<Value> = Value extends readonly unknown[]
  ? { [Index in keyof Value]: InputValue<Value[Index]> }
  : Value extends object
    ? ComponentInputRecord<Value>
    : Extract<Value, string | number | boolean | null>

export type ComponentInputRecord<Inputs> = Inputs extends readonly unknown[] | CallableFunction
  ? never
  : {
      [Key in keyof Inputs]: Key extends symbol
        ? never
        : InputValue<Inputs[Key]> | ({} extends Pick<Inputs, Key> ? undefined : never)
    }

/** The same canonical record keys the loader and supplies its props in every renderer. */
export function serializeComponentInputs(props: Record<string, unknown>) {
  const ancestors = new Set<object>()

  function normalize(value: unknown): unknown {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value
    if (typeof value === 'number' && Number.isFinite(value)) return value

    if (value === null || typeof value !== 'object' || ancestors.has(value)) {
      throw new TypeError('Managed component inputs must be acyclic JSON values.')
    }

    if (Object.getOwnPropertySymbols(value).some((key) => Object.prototype.propertyIsEnumerable.call(value, key))) {
      throw new TypeError('Component inputs cannot contain symbol keys.')
    }

    ancestors.add(value)

    let result: unknown
    if (Array.isArray(value)) {
      if (Object.keys(value).length !== value.length) throw new TypeError('Expected a dense component input array.')

      result = Array.from({ length: value.length }, (_, index) => {
        if (!Object.hasOwn(value, index)) throw new TypeError('Expected a dense component input array.')

        return normalize(value[index])
      })
    } else {
      const prototype = Object.getPrototypeOf(value)
      if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Expected a plain component input.')

      const fields: [string, unknown][] = []
      for (const key of Object.keys(value).sort()) {
        const field: unknown = Reflect.get(value, key)
        if (field !== undefined) fields.push([key, normalize(field)])
      }

      result = Object.fromEntries(fields)
    }

    ancestors.delete(value)

    return result
  }

  for (const key of ['data', 'loaderData', 'params', 'search']) {
    if (Object.hasOwn(props, key)) throw new TypeError(`Waypoint supplies the component prop "${key}".`)
  }

  return JSON.stringify(normalize(props))
}

/** Only strings produced by serializeComponentInputs are passed between the renderers. */
export function parseComponentInputs(encoded: string): Record<string, unknown> {
  return JSON.parse(encoded)
}
