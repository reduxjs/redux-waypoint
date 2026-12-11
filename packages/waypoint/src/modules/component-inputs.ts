/**
 * Check the declared fields structurally so ordinary interfaces need no index signature.
 * Optional object fields may be omitted. Array elements must have a value. Plain prototypes,
 * finite numbers and cycles can only be checked at runtime.
 */
export type ComponentInputRecord<Inputs> = Inputs extends readonly unknown[] | CallableFunction
  ? never
  : {
      [Key in keyof Inputs]: Key extends symbol ? never : JsonValue<Inputs[Key]> | UndefinedIfOptional<Inputs, Key>
    }

/** Check a value that travels as JSON. Arrays and records are checked element by element. */
export type JsonValue<Value> = Value extends readonly unknown[]
  ? { [Index in keyof Value]: JsonValue<Value[Index]> }
  : Value extends object
    ? ComponentInputRecord<Value>
    : Extract<Value, string | number | boolean | null>

/** Only optional fields may be undefined. The encoder leaves those fields out. */
type UndefinedIfOptional<Inputs, Key extends keyof Inputs> = {} extends Pick<Inputs, Key> ? undefined : never

const injectedProps = ['data', 'loaderData', 'params', 'search', 'retry']

/** JSON uses the same spelling for `-0` and `0`. Reject non-finite numbers before JSON can turn them into `null`. */
function isJsonPrimitive(value: unknown) {
  return (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'string' ||
    (typeof value === 'number' && Number.isFinite(value))
  )
}

/** JSON skips symbol keys. Reject enumerable ones so two different inputs can't silently share a loader result. */
function hasEnumerableSymbolKey(value: object) {
  return Object.getOwnPropertySymbols(value).some((key) => Object.prototype.propertyIsEnumerable.call(value, key))
}

/** Check only the current chain of parents for cycles. Two sibling fields can refer to the same object. */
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

/** Every array element must be present. Named properties wouldn't survive the JSON round trip. */
function normalizeArray(array: unknown[], ancestors: Set<object>) {
  // A named property can make up for a missing index in the key count. Check each index too.
  if (Object.keys(array).length !== array.length) throw new TypeError('Expected a dense component input array.')

  return Array.from({ length: array.length }, (_, index) => {
    if (!Object.hasOwn(array, index)) throw new TypeError('Expected a dense component input array.')

    return normalizeInput(array[index], ancestors)
  })
}

/** Sorting keys and omitting undefined fields gives equivalent props the same cache key. */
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

/** Use the same JSON string to identify shared loader work and to reconstruct the caller props during rendering. */
export function serializeComponentInputs(props: Record<string, unknown>) {
  for (const key of injectedProps) {
    if (Object.hasOwn(props, key)) throw new TypeError(`Waypoint supplies the component prop "${key}".`)
  }

  // A caller's children are content for the view, so they never identify the component's loader work.
  if (Object.hasOwn(props, 'children')) throw new TypeError('Component inputs cannot include children.')

  return JSON.stringify(normalizeInput(props, new Set<object>()))
}

/** Only strings produced by serializeComponentInputs are passed between the renderers. */
export function parseComponentInputs(encoded: string): Record<string, unknown> {
  return JSON.parse(encoded)
}

/** Equivalent caller props share a loader result, browser request and navigation frame. */
export function componentResultKey(file: string, caller: string) {
  return JSON.stringify([file, caller])
}

/** Hydration replays each position in the SSR tree. A navigation can retain a different layout. */
export function documentFrameKey(position: string, file: string, caller: string) {
  return JSON.stringify([position, file, caller])
}
