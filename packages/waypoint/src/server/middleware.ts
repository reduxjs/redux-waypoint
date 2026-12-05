import type { RequestMiddleware } from '../modules/module-types'

import { waitForRequestWork } from './request-work'
import { statusDocument } from './status-document'

type Next = () => Promise<Response>
type Downstream = () => Response | Promise<Response>
type MiddlewareResult = Response | void | Promise<Response | void>

/** One middleware bound to the arguments for its place in the chain. */
export type MiddlewareStep = (next: Next) => MiddlewareResult

/**
 * Check a `middleware` export when the handler is created, so a mistake fails before the first request. Requests run
 * the returned copy, so a later change to the exported array can't skip middleware that was checked here.
 */
export function readMiddleware(value: unknown, owner: string): readonly RequestMiddleware[] {
  if (Array.isArray(value)) {
    // Copy by index. `every` skips the holes of a sparse array and an array's own iterator can skip entries, but an
    // index reads each of them.
    const middleware: unknown[] = Array.from({ length: value.length }, (_, index: number) => value[index])
    if (middleware.every((entry): entry is RequestMiddleware => typeof entry === 'function')) return middleware
  }

  throw new TypeError(`${owner} must export middleware as an array of functions.`)
}

/** Give each middleware its own arguments object, so one middleware can't change another's arguments. */
export function bindMiddleware<Args extends object>(
  middleware: (args: Args, next: Next) => MiddlewareResult,
  args: NoInfer<Args>,
): MiddlewareStep {
  return (next) => middleware({ ...args }, next)
}

/** Outer middleware and the handler may change the headers, but `Response.redirect()` headers are immutable. */
function copyResponse(response: Response) {
  try {
    return new Response(response.body, response)
  } catch (error) {
    // `Response.error()` and a Response whose body was already read or locked can't be copied.
    console.error(error)
    return statusDocument(500)
  }
}

/** A thrown Response answers the request. Any other error is logged and answered with a 500 page. */
function recover(error: unknown, signal: AbortSignal) {
  signal.throwIfAborted()
  if (error instanceof Response) return copyResponse(error)

  console.error(error)
  return statusDocument(500)
}

/** Stop waiting when the request is aborted. A Response the abandoned middleware returns later is never sent. */
function waitForStep(output: Promise<unknown>, signal: AbortSignal) {
  const cancelLateResponse = (late: unknown) => {
    if (late instanceof Response) void late.body?.cancel(signal.reason).catch(() => {})
  }

  return waitForRequestWork(output, signal).catch((error: unknown) => {
    if (signal.aborted) void output.then(cancelLateResponse, () => {})
    throw error
  })
}

/**
 * A disconnect rejects the promise `next()` returns, and middleware that the disconnect abandoned may never wait for
 * it. Handle the rejection so a disconnect can't crash the process. Middleware that waits for the promise still sees
 * the rejection.
 */
function markHandled(response: Promise<Response>) {
  void response.catch(() => {})
  return response
}

/**
 * The downstream response is never sent unless `answer` uses its body, so cancel that body once the response arrives,
 * even after the answer was sent. Canceling the page's body stops its loaders and rendering.
 *
 * Wait until the answer was delivered, and one more task, before deciding. Middleware that wraps the body has started
 * reading it by then, even through a lazy stream such as `ReadableStream.from()` that reads only when delivery does,
 * so a locked body is kept. After `clone()`, only the branch that the answer doesn't use is canceled.
 */
function discardDownstream(downstream: Promise<Response> | undefined, delivered: Promise<unknown>, answer?: Response) {
  if (!downstream) return

  void Promise.all([downstream, delivered]).then(
    ([{ body }]) => {
      setTimeout(() => {
        if (body && body !== answer?.body && !body.locked) void body.cancel().catch(() => {})
      })
    },
    // Only an abort rejects the downstream response, and the aborted request ends its work.
    () => {},
  )
}

/**
 * Run one middleware around the rest of the chain. If it returns nothing, continue the chain, or use the
 * downstream response when it already called `next()`.
 */
async function runStep(
  step: MiddlewareStep,
  downstream: Downstream,
  signal: AbortSignal,
  delivered: Promise<unknown>,
): Promise<Response> {
  let nextResponse: Promise<Response> | undefined
  let settled = false

  function next() {
    if (nextResponse) throw new Error('Middleware called next() more than once.')
    // An aborted request also abandons any middleware still running, so report the abort first.
    if (signal.aborted) return markHandled(Promise.reject(signal.reason))
    // Without a disconnect, this is a mistake in the middleware. Leave it for the runtime to report if unhandled.
    if (settled) return Promise.reject(new Error('Middleware called next() after it returned.'))

    // Start the rest of the chain now, and report a synchronous throw from it as a rejection. Only a disconnect
    // rejects it, because the rest of the chain answers every other error with a response.
    nextResponse = new Promise<Response>((resolve) => {
      resolve(downstream())
    })

    return markHandled(nextResponse)
  }

  function answer(response: Response) {
    discardDownstream(nextResponse, delivered, response)
    return response
  }

  let result: unknown

  try {
    const output: unknown = step(next)
    result = output instanceof Promise ? await waitForStep(output, signal) : output
  } catch (error) {
    // recover() rethrows an abort. The aborted request sends nothing, so it discards the downstream response too.
    if (signal.aborted) discardDownstream(nextResponse, delivered)
    return answer(recover(error, signal))
  } finally {
    settled = true
  }

  if (result === undefined) return nextResponse ?? downstream()
  if (!(result instanceof Response)) {
    return answer(recover(new TypeError('Middleware must return a Response or nothing.'), signal))
  }

  return answer(copyResponse(result))
}

/** The final step answers like middleware does: a thrown Response is used, and other errors become a 500 page. */
function runLast(last: Downstream, signal: AbortSignal): Response | Promise<Response> {
  try {
    const response = last()
    return response instanceof Promise ? response.catch((error: unknown) => recover(error, signal)) : response
  } catch (error) {
    return recover(error, signal)
  }
}

/**
 * Run `steps` in order around `last`. `signal` is the incoming request's signal: every wait races it, because the
 * response's signal also aborts when an answer that didn't wait for `next()` ends, and that isn't a cancellation.
 * Without steps, `last` runs directly, so a synchronous `last` still answers synchronously. `delivered` settles once
 * the final response was handed to the caller, or the request failed.
 */
export function runMiddleware(
  steps: readonly MiddlewareStep[],
  last: Downstream,
  signal: AbortSignal,
  delivered: Promise<unknown>,
): Response | Promise<Response> {
  function run(index: number): Response | Promise<Response> {
    // Nothing runs after an abort, so no loader starts late.
    signal.throwIfAborted()

    if (index === steps.length) return runLast(last, signal)

    // Only the end of the chain runs `last`. A missing step fails closed, so it can't skip later authorization.
    const step = steps[index]
    if (typeof step !== 'function') return recover(new TypeError(`Middleware step ${index} is not a function.`), signal)

    return runStep(step, () => run(index + 1), signal, delivered)
  }

  return run(0)
}
