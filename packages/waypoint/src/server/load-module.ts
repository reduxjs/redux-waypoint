import type { ObservedRecord, PromiseReader } from '../modules/promise-reader'

import { observeRecord } from '../modules/promise-reader'
import { hasQueryHandleControls, queryHandleIssue } from '../modules/query-handle'
import { readResponseRecord } from '../modules/response'
import { renderedBodyHeaders } from './response-headers'

/** How a loader's top-level result settled. A synchronous result is known without an await. */
type LoaderOutcome = { status: 'fulfilled'; value: unknown } | { status: 'rejected'; error: unknown }

/** The status, with its status text, and the headers that routes chose for the page they render. */
export type PageOptions = { status?: { status: number; statusText: string }; headers: Headers }

/**
 * How a route loader's top-level result settled: a record that renders with the status and headers the route chose, a
 * native Response that answers in place of the page, or a failure for the route's ErrorBoundary.
 */
export type RouteOutcome =
  | ({ kind: 'page'; record: ObservedRecord } & PageOptions)
  | { kind: 'response'; response: Response }
  | { kind: 'failed'; error: unknown }

/**
 * Start the loader now, even if React never renders its route. A missing or synchronous loader needs no extra await.
 * Report a synchronous failure the way the loader's promise would.
 */
function runLoader<Args>(
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
): LoaderOutcome | Promise<LoaderOutcome> {
  try {
    const result = loader === undefined ? {} : loader(args)
    const pendingResult = reader.track(result)
    if (!pendingResult) return { status: 'fulfilled', value: result }

    return pendingResult.promise.then(
      (value) => ({ status: 'fulfilled', value }),
      (error: unknown) => ({ status: 'rejected', error }),
    )
  } catch (error) {
    return { status: 'rejected', error }
  }
}

/**
 * Apply `read` to the outcome now if the loader was synchronous, or when its promise settles. Either way, `read`
 * failing gives a rejected promise.
 */
function readOutcome<Result>(
  outcome: LoaderOutcome | Promise<LoaderOutcome>,
  read: (outcome: LoaderOutcome) => Result,
): Result | Promise<Result> {
  if (outcome instanceof Promise) return outcome.then(read)

  try {
    return read(outcome)
  } catch (error) {
    return Promise.reject(error)
  }
}

/** A Response that Waypoint won't send still has a body, which may be an open connection to another server. */
export function discardResponse(response: Response) {
  void response.body?.cancel().catch(() => {})
}

/**
 * Let go of a loader's result that Waypoint won't use. Observing the deferred fields of a `response()` record handles
 * their rejections, as it does for a record that renders.
 */
function discardResult(result: unknown, reader: PromiseReader) {
  if (result instanceof Response) discardResponse(result)

  const wrapped = readResponseRecord(result)
  if (wrapped) observeRecord(wrapped.data, reader)
}

/** Track each deferred field once and handle its rejection, even when the page never renders. */
function observeLoaderRecord(file: string, value: unknown, reader: PromiseReader, producer: string) {
  // Check the original thenables while observing them, so getters run once and sibling rejections are still handled.
  let handleField: PropertyKey | undefined
  const record = observeRecord(value, reader, producer, (key, field) => {
    if (hasQueryHandleControls(field)) handleField ??= key
  })
  if (!record) throw new TypeError(`Loader for "${file}" must return a plain record.`)

  if (handleField !== undefined) {
    throw new TypeError(`Loader for "${file}", field "${String(handleField)}": ${queryHandleIssue}`)
  }

  return record
}

/**
 * Start a managed component's loader. A component returns data for its own view: only a route loader can choose the
 * page's status and headers or answer in its place.
 */
export function startModuleLoader<Args>(
  file: string,
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
  producer = file,
): ObservedRecord | Promise<ObservedRecord> {
  return readOutcome(runLoader(loader, args, reader), (outcome) => {
    const result = outcome.status === 'fulfilled' ? outcome.value : outcome.error

    if (result instanceof Response || readResponseRecord(result)) {
      discardResult(result, reader)
      throw new TypeError(
        `Loader for "${file}" can't answer with response() or a Response. Only a route loader can choose the ` +
          'response; a component loader returns a plain record.',
      )
    }

    if (outcome.status === 'rejected') throw outcome.error
    return observeLoaderRecord(file, outcome.value, reader, producer)
  })
}

/**
 * Read the status and headers that `response()` received. A mistake in them fails the loader, as an invalid record
 * would, instead of failing the page after it renders.
 */
function readPageOptions(file: string, init: object): PageOptions {
  let checked: Response
  try {
    checked = new Response(null, init)
  } catch (error) {
    throw new TypeError(`Loader for "${file}" passed invalid options to response().`, { cause: error })
  }

  for (const name of checked.headers.keys()) {
    if (renderedBodyHeaders.has(name)) {
      throw new TypeError(
        `Loader for "${file}" can't set ${name} with response(). Waypoint sets the headers that describe the body ` +
          'it renders.',
      )
    }
  }

  const hasStatus = Reflect.get(init, 'status') !== undefined
  const status = hasStatus ? { status: checked.status, statusText: checked.statusText } : undefined

  return { ...(status && { status }), headers: checked.headers }
}

/**
 * Start a route's loader. It can wrap its record with `response()` to choose the page's status and headers, or return
 * or throw a native Response that answers in place of the page. Its other failures go to the route's ErrorBoundary.
 */
export function startRouteLoader<Args>(
  file: string,
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
): RouteOutcome | Promise<RouteOutcome> {
  /** Classify the settled result. Returning and throwing a native Response answer the same way. */
  function read(outcome: LoaderOutcome): RouteOutcome {
    const result = outcome.status === 'fulfilled' ? outcome.value : outcome.error
    if (result instanceof Response) return { kind: 'response', response: result }

    const wrapped = readResponseRecord(result)
    if (outcome.status === 'rejected') {
      if (!wrapped) return { kind: 'failed', error: outcome.error }

      discardResult(result, reader)
      return {
        kind: 'failed',
        error: new TypeError(`Loader for "${file}" threw a response() result. Return it instead.`),
      }
    }

    try {
      // Observe the record first, so invalid options still handle its deferred fields' rejections.
      const record = observeLoaderRecord(file, wrapped ? wrapped.data : outcome.value, reader, file)
      const options = wrapped ? readPageOptions(file, wrapped.init) : { headers: new Headers() }

      return { kind: 'page', record, ...options }
    } catch (error) {
      return { kind: 'failed', error }
    }
  }

  return readOutcome(runLoader(loader, args, reader), read)
}
