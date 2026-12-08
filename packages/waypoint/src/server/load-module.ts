import type { ObservedRecord, PromiseReader } from '../modules/promise-reader'

import { observeRecord } from '../modules/promise-reader'
import { readResponseRecord } from '../modules/response'
import { renderedBodyHeaders } from './response-headers'

/** How a loader's top-level result settled. A synchronous result is known without an await. */
type LoaderOutcome = { status: 'fulfilled'; value: unknown } | { status: 'rejected'; error: unknown }

/** The status, with its status text, and the headers that routes chose for the page they render. */
export type PageOptions = { status?: { status: number; statusText: string }; headers: Headers }

/**
 * What a route that declares `loaderResponse` decided about the HTTP response once its loader's top-level result
 * settled: the status and headers of the page it renders, a native Response that answers in place of the page, or a
 * failure that adds nothing.
 */
export type LoaderAnswer =
  | ({ kind: 'page' } & PageOptions)
  | { kind: 'response'; response: Response }
  | { kind: 'failed' }

/** A route loader's record for its views and selectors, and its answer for the response. */
type RouteLoad = {
  record: ObservedRecord | Promise<ObservedRecord>
  answer: LoaderAnswer | Promise<LoaderAnswer>
}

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

/** Observe the loader's record. Its deferred fields start streaming once observed. */
function observeLoaderRecord(file: string, value: unknown, reader: PromiseReader, producer: string) {
  const record = observeRecord(value, reader, producer)
  if (!record) throw new TypeError(`Loader for "${file}" must return a plain record.`)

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
 * Start a route's loader. A route that exports `loaderResponse = 'blocking'` can wrap its record with `response()`, or
 * return or throw a native Response that answers in place of the page. Any other route that does so fails, whether
 * its loader settles early or late, so the same loader never succeeds or fails depending on timing.
 */
export function startRouteLoader<Args>(
  file: string,
  loader: ((args: Args) => unknown) | undefined,
  args: Args,
  reader: PromiseReader,
  declared: boolean,
): RouteLoad {
  function fail(error: unknown): RouteLoad {
    return { record: Promise.reject(error), answer: { kind: 'failed' } }
  }

  function undeclared(result: unknown) {
    discardResult(result, reader)
    return fail(
      new TypeError(
        `Loader for "${file}" answered with response() or a Response, but its route doesn't wait for its loader. ` +
          "Export loaderResponse = 'blocking' from the route.",
      ),
    )
  }

  /** Classify the settled result. Returning and throwing a native Response answer the same way. */
  function read(outcome: LoaderOutcome): RouteLoad {
    const result = outcome.status === 'fulfilled' ? outcome.value : outcome.error
    const wrapped = readResponseRecord(result)

    // The route never renders, so its record never settles. Each request gets its own, so whatever waits for it goes
    // away with the request.
    if (result instanceof Response) {
      if (!declared) return undeclared(result)
      return { record: new Promise<never>(() => {}), answer: { kind: 'response', response: result } }
    }

    if (!declared && wrapped) return undeclared(result)
    if (outcome.status === 'rejected') {
      if (!wrapped) return fail(outcome.error)

      discardResult(result, reader)
      return fail(new TypeError(`Loader for "${file}" threw a response() result. Return it instead.`))
    }

    try {
      // Observe the record first, so invalid options still handle its deferred fields' rejections.
      const record = observeLoaderRecord(file, wrapped ? wrapped.data : outcome.value, reader, file)
      const options = wrapped ? readPageOptions(file, wrapped.init) : { headers: new Headers() }

      return { record, answer: { kind: 'page', ...options } }
    } catch (error) {
      return fail(error)
    }
  }

  const load = readOutcome(runLoader(loader, args, reader), read)
  if (!(load instanceof Promise)) return load

  return { record: load.then(({ record }) => record), answer: load.then(({ answer }) => answer) }
}
