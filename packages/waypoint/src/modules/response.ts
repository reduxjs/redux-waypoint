import type { ModuleRecord } from './module-types'

import { httpStatus } from './http-status'
import { isPlainRecord } from './promise-reader'

/**
 * The host's standard `ResponseInit`, read from its `Response` constructor. The core compiles without DOM or Node
 * types, where there is no `Response`, so it can't name `ResponseInit` directly.
 */
export type HostResponseInit = typeof globalThis extends {
  Response: abstract new (body?: never, init?: infer Init) => unknown
}
  ? NonNullable<Init>
  : never

type RecordOptions = Omit<HostResponseInit, 'status'> & { status?: number | keyof typeof httpStatus | undefined }

/** Release an unused response body without waiting for its producer or propagating cancellation errors. */
export function discardResponse(
  response: { body: { cancel(reason?: unknown): Promise<void> } | null },
  reason?: unknown,
) {
  void response.body?.cancel(reason).catch(() => {})
}

/** Where a `ResponseRecord` keeps its record. Only Waypoint reads it. */
const loaderRecord: unique symbol = Symbol('Waypoint loader record')

/** Where a `ResponseRecord` keeps its response options. A symbol key keeps them out of JSON. */
const responseOptions: unique symbol = Symbol('Waypoint response options')

/** The record's keys, for the type system only. */
declare const recordKeys: unique symbol

/**
 * A loader record with the HTTP status and headers of the page its route renders, as `response()` returns it. Loader
 * data types unwrap it, so views, selectors and the routes below receive only the record.
 *
 * `Keys` keeps the branches of a loader's inferred return type apart. Without it, a record with fewer fields would
 * absorb a branch that has more, as a supertype does in a union, and the extra fields would disappear from the data.
 * A return type annotation can still name a wider record, as in `ResponseRecord<{ user: User | null }>`.
 */
export interface ResponseRecord<Data extends object, Keys extends PropertyKey = keyof Data> {
  readonly [loaderRecord]: Data
  readonly [recordKeys]: Keys
}

/** Any `response()` result, whatever its record. */
export type SomeResponseRecord = { readonly [loaderRecord]: object }

/** Report data that isn't a loader record where `response()` receives it. */
type CheckedData<Data> = [ModuleRecord<Data>] extends [never]
  ? { 'response() data': 'Pass a record of fields, as a loader returns.' }
  : unknown

/**
 * What `response()` returns. It isn't a plain object, so a result that Waypoint doesn't unwrap fails as a loader that
 * returned no record instead of reaching the page.
 */
class LoaderRecordResponse<Data extends object> implements ResponseRecord<Data> {
  readonly [loaderRecord]: Data
  readonly [responseOptions]: object
  declare readonly [recordKeys]: keyof Data

  constructor(data: Data, init: object) {
    this[loaderRecord] = data
    this[responseOptions] = init
  }
}

/**
 * A rendered page has a body, so it can't use a status whose response has none or one whose body is part of another
 * response. A redirect has no page to render, so a loader answers with a native `Response` for one.
 */
function isPageStatus(status: number) {
  const noBody = status === 204 || status === 205 || (status >= 300 && status < 400)
  const partial = status === 206

  return Number.isInteger(status) && status >= 200 && status <= 599 && !noBody && !partial
}

/**
 * Return a route loader's record with the HTTP status and headers of the page it renders. The status can be a
 * number or its name, such as `404` or `'not_found'`. The route renders as usual
 * with the record, even for a 4xx or 5xx status, so it can show its own not-found view inside its layouts. The record
 * keeps a loader's typing, shallow Promise resolution and deferred fields. The status and headers stay on the server:
 * they never reach Flight data or Redux state.
 *
 * Headers and status can't change once the response starts, so the response waits for every matched route loader's
 * top-level result. A streamed page doesn't wait for the deferred fields inside it. The deepest route's status wins.
 * Headers merge from the root route to the deepest one: the deepest value of a header wins, `Set-Cookie` values
 * accumulate and `Vary` keeps every value. Only Waypoint sets the headers that describe the page's body, such as
 * `Content-Type` and `Content-Length`, so a loader that passes one fails. Middleware can still change the response.
 *
 * A route loader can also return or throw a native `Response`, such as `Response.redirect()`, to answer in place of the
 * page. The outermost route that does so wins, and its Response gets the cookies of the routes above it. A client
 * navigation follows a same-origin redirect. It loads any other Response as a document, which runs the loaders again.
 *
 * @example
 * export async function loader({ request }: LoaderArgs<Module>) {
 *   const session = await openSession(request)
 *   return response({ user: session.user }, { headers: { 'Set-Cookie': sessionCookie(session) } })
 * }
 */
export function response<Data extends object>(
  data: Data & CheckedData<Data>,
  init?: RecordOptions,
): ResponseRecord<Data> {
  if (!isPlainRecord(data)) throw new TypeError('response() needs a plain record of loader data.')

  const options: unknown = init ?? {}
  if (typeof options !== 'object' || options === null) throw new TypeError('response() options must be a ResponseInit.')

  const supplied: unknown = Reflect.get(options, 'status')
  let status = supplied
  if (typeof supplied === 'string') {
    if (!Object.hasOwn(httpStatus, supplied)) throw new RangeError(`Unknown HTTP status "${supplied}".`)
    status = httpStatus[supplied as keyof typeof httpStatus]
  }

  if (status !== undefined && (typeof status !== 'number' || !isPageStatus(status))) {
    throw new RangeError(
      `response() can't render a page with status ${String(status)}. Use a status from 200 to 599 that has a ` +
        "complete body and isn't a redirect, or answer with a native Response, such as Response.redirect().",
    )
  }

  return new LoaderRecordResponse<Data>(data, status === supplied ? options : { ...options, status })
}

/** The record and response options that a `response()` call wrapped, if `value` is one. */
export function readResponseRecord(value: unknown): { data: object; init: object } | undefined {
  if (value instanceof LoaderRecordResponse) return { data: value[loaderRecord], init: value[responseOptions] }
}
