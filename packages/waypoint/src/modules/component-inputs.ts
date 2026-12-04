/**
 * Check the declared fields structurally so ordinary interfaces need no index signature.
 * Optional object fields may be omitted. Array elements must have a value. Plain prototypes,
 * finite numbers and cycles can only be checked at runtime.
 */
export type ComponentInputRecord<Inputs> = Inputs extends readonly unknown[] | CallableFunction
  ? never
  : {
      [Key in keyof Inputs]: Key extends symbol ? never : InputValue<Inputs[Key]> | UndefinedIfOptional<Inputs, Key>
    }

/** Arrays check each element, objects must be input records themselves, and anything else must be a JSON primitive. */
type InputValue<Value> = Value extends readonly unknown[]
  ? { [Index in keyof Value]: InputValue<Value[Index]> }
  : Value extends object
    ? ComponentInputRecord<Value>
    : Extract<Value, string | number | boolean | null>

/** An optional field may also be set to undefined, which serialization omits. */
type UndefinedIfOptional<Inputs, Key extends keyof Inputs> = {} extends Pick<Inputs, Key> ? undefined : never

/** Waypoint supplies these props itself, so a caller cannot pass them as inputs. */
const injectedProps = ['data', 'loaderData', 'params', 'search']

/** Numbers must be finite. JSON encodes negative zero as zero, so signed zeros share one encoding. */
function isJsonPrimitive(value: unknown) {
  return (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

/** Whether the object has an own enumerable symbol key, which serialization would silently drop. */
function hasEnumerableSymbolKey(value: object) {
  return Object.getOwnPropertySymbols(value).some((key) => Object.prototype.propertyIsEnumerable.call(value, key))
}

/**
 * Validate one input value and rebuild it in canonical form. The ancestors are the objects on the
 * path to this value: an object may appear more than once in the inputs, but never inside itself.
 */
function normalizeInput(value: unknown, ancestors: Set<object>): unknown {
  if (isJsonPrimitive(value)) return value

  if (typeof value !== 'object' || value === null || ancestors.has(value)) {
    throw new TypeError('Managed component inputs must be acyclic JSON values.')
  }

  if (hasEnumerableSymbolKey(value)) throw new TypeError('Component inputs cannot contain symbol keys.')

  ancestors.add(value)
  const normalized = Array.isArray(value) ? normalizeArray(value, ancestors) : normalizeRecord(value, ancestors)
  ancestors.delete(value)

  return normalized
}

/** Normalize each element, rejecting arrays with holes or extra named properties. */
function normalizeArray(array: unknown[], ancestors: Set<object>) {
  // Extra named properties and holes both change the key count, but together they can cancel out.
  if (Object.keys(array).length !== array.length) throw new TypeError('Expected a dense component input array.')

  return Array.from({ length: array.length }, (_, index) => {
    if (!Object.hasOwn(array, index)) throw new TypeError('Expected a dense component input array.')

    return normalizeInput(array[index], ancestors)
  })
}

/** Sort the keys and omit undefined fields, so equivalent records encode identically. */
function normalizeRecord(record: object, ancestors: Set<object>) {
  const prototype = Object.getPrototypeOf(record)
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Expected a plain component input.')

  const fields: [string, unknown][] = []
  for (const key of Object.keys(record).sort()) {
    const field: unknown = Reflect.get(record, key)
    if (field !== undefined) fields.push([key, normalizeInput(field, ancestors)])
  }

  return Object.fromEntries(fields)
}

/**
 * Encode a managed component's caller inputs as canonical JSON. Equivalent inputs produce the same
 * string, which identifies their shared loader work and supplies the component's props in every renderer.
 */
export function serializeComponentInputs(props: Record<string, unknown>) {
  for (const key of injectedProps) {
    if (Object.hasOwn(props, key)) throw new TypeError(`Waypoint supplies the component prop "${key}".`)
  }

  return JSON.stringify(normalizeInput(props, new Set<object>()))
}

/** Only strings produced by serializeComponentInputs are passed between the renderers. */
export function parseComponentInputs(encoded: string): Record<string, unknown> {
  return JSON.parse(encoded)
}
