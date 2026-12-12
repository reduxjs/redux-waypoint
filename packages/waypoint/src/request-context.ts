import type { DocumentAttributes } from './document-attributes'

declare const valueType: unique symbol

/**
 * Names one request context value. Create each key once, at module scope, and import it wherever the value is set or
 * read: keys match by identity, not by name. Keys have no value, so shared modules can import them.
 */
export interface ContextKey<Value> {
  readonly name: string
  /** Type-only. Keeps keys invariant, so a key for `User` can't be used as a key for `User | null`. */
  readonly [valueType]?: (value: Value) => Value
}

/**
 * Create a key that middleware sets with `context.set(key, value)` and loaders read with `context.get(key)`. `Value`
 * types both calls, and `name` identifies the key in error messages. Application context values stay on the server.
 * `get` throws for a key that no middleware set, so set each key on every request, for example to `null` when no
 * user is signed in.
 *
 * @example
 * export const currentUser = createContextKey<User | null>('current user')
 */
/* @__NO_SIDE_EFFECTS__ */
export function createContextKey<Value>(name: string): ContextKey<Value> {
  return Object.freeze({ name })
}

export type DocumentRendering = 'streaming' | 'complete'

/**
 * How a document request's HTML arrives. `'streaming'` sends the page's first part as soon as it's ready, and a script
 * moves content that streams in later into place. Middleware can set `'complete'` instead: Waypoint waits for all of
 * the page's content and writes it in place, so the page shows everything without JavaScript and still hydrates when
 * JavaScript is on. Use it for pages that must work without JavaScript, for crawlers, or for every page of an
 * application that prefers conventional server rendering.
 *
 * Waypoint sets this key before the application middleware runs, to `'streaming'`, or to `'complete'` for the page
 * that answers an invalid native form submission. It reads the key when the loaders start. Client navigations,
 * refreshes, actions and HEAD requests ignore it.
 *
 * A complete document sends nothing until its content is ready, and `next()` resolves only then. A loader field that
 * never settles keeps the request waiting until the client disconnects. A failure outside an `ErrorBoundary` answers
 * with a 500 page, wherever it happens in the page. React still moves a Suspense boundary out of place when its
 * content has an eagerly loaded image inside a `<ViewTransition>`, so that content needs JavaScript.
 *
 * @example
 * // A page whose forms must work without JavaScript.
 * const completeDocument: RequestMiddleware = ({ context }) => {
 *   context.set(documentRendering, 'complete')
 * }
 */
export const documentRendering = createContextKey<DocumentRendering>('document rendering')

/** Attributes for html, head and body. Set these before next(). The hydrated document keeps them until it unloads. */
export const documentAttributes = createContextKey<DocumentAttributes>('document attributes')

/**
 * The CSP nonce for scripts in this document. Supply a fresh, cryptographically random base64 or base64url
 * value and set the matching Content-Security-Policy header in middleware. Defaults to undefined.
 * The GET pass for an invalid native submission inherits the POST's nonce. Middleware running on both
 * passes should reuse an existing value so its response header agrees with the rendered document.
 */
export const documentNonce = createContextKey<string | undefined>('document nonce')

/** Server-only values that middleware provided for the current request. */
export interface RequestContext {
  /** Throws when no middleware set this key during the request. */
  get<Value>(key: ContextKey<Value>): Value
}

// Recognize the reader by identity without retaining it or accepting a custom extra with a similar get method.
const requestReaders = new WeakSet<object>()

/**
 * Read the current request context from RTK Query's API argument. SSR presentation stores, browser stores
 * and thunks with unrelated custom extra arguments have no request context.
 */
export function requestContext({ extra }: { extra: unknown }): RequestContext | undefined {
  if (typeof extra !== 'object' || extra === null || !requestReaders.has(extra)) return undefined

  return extra as RequestContext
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

  requestReaders.add(loaders)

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
