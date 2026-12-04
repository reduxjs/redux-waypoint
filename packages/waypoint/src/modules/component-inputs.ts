/** JSX inputs identify request-local work by value. Reject inputs that JSON would
 * silently omit or conflate, and keep object insertion order out of the identity.
 */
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
      result = Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, normalize(Reflect.get(value, key))]),
      )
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
