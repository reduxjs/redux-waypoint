declare const valueType: unique symbol

/**
 * Names one request context value. Create each key once, at module scope. Keys have no value, so shared modules
 * can import them.
 */
export interface ContextKey<Value> {
  readonly name: string
  /** Type-only. Keeps keys invariant, so a key for `User` can't be used as a key for `User | null`. */
  readonly [valueType]?: (value: Value) => Value
}

/** Create a key that middleware sets with `context.set(key, value)` and loaders read with `context.get(key)`. */
/* @__NO_SIDE_EFFECTS__ */
export function createContextKey<Value>(name: string): ContextKey<Value> {
  return Object.freeze({ name })
}

/** Server-only values that middleware provided for the current request. */
export interface RequestContext {
  /** Throws when no middleware set this key during the request. */
  get<Value>(key: ContextKey<Value>): Value
}

/** Middleware can also set values until the matched loaders start. */
export interface MiddlewareContext extends RequestContext {
  set<Value>(key: ContextKey<Value>, value: NoInfer<Value>): void
}

/**
 * Create one request's context. Loaders get a separate reader without `set`, so even a cast can't change a value.
 * Seal it before any loader starts, so parallel loaders read the same values.
 */
export function createRequestContext() {
  // Keys are invariant, so a `ContextKey<User>` isn't a `ContextKey<unknown>`. Use the key's identity instead.
  const values = new Map<object, unknown>()
  let sealed = false

  const loaders: RequestContext = {
    get<Value>(key: ContextKey<Value>) {
      if (!values.has(key)) {
        throw new Error(`Request context "${key.name}" has no value. Set it in middleware before loaders start.`)
      }

      return values.get(key) as Value
    },
  }

  const middleware: MiddlewareContext = {
    get: loaders.get,
    set(key, value) {
      if (sealed) throw new Error(`Cannot set request context "${key.name}" after loaders start.`)

      values.set(key, value)
    },
  }

  return {
    middleware,
    loaders,
    seal() {
      sealed = true
    },
  }
}
