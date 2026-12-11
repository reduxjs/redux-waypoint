import type { RequestMiddleware } from '../modules/module-types'
import type { ReportFailure } from './error-reporting'

import { logFailure } from './error-reporting'
import { waitForRequestWork } from './request-work'
import { statusDocument } from './status-document'

type Next = () => Promise<Response>
type Downstream = () => Response | Promise<Response>
type MiddlewareResult = Response | void | Promise<Response | void>

/** One middleware bound to the arguments for its place in the chain. */
export type MiddlewareStep = ((next: Next) => MiddlewareResult) & { file?: string }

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
  file?: string,
): MiddlewareStep {
  const step: MiddlewareStep = (next) => middleware({ ...args }, next)
  if (file) step.file = file
  return step
}

/** Outer middleware and the handler may change the headers, but `Response.redirect()` headers are immutable. */
export function copyResponse(response: Response, report: (error: unknown) => void): Response {
  try {
    return new Response(response.body, response)
  } catch (error) {
    // `Response.error()` and a Response whose body was already read or locked can't be copied.
    report(error)
    return statusDocument(500)
  }
}

/** A thrown Response answers the request. Any other error is logged and answered with a 500 page. */
function recover(error: unknown, signal: AbortSignal, report: (error: unknown) => void) {
  signal.throwIfAborted()
  if (error instanceof Response) return copyResponse(error, report)

  report(error)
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
 * Cancel the downstream body when the response that middleware answered with doesn't send it. Canceling the page's
 * body stops its loaders and rendering.
 *
 * Without `answer`, or when `answer` has no body, nothing can read the downstream body, so cancel it as soon as it
 * arrives. Any other answer may read it at any point while it streams, for example through a lazy transform, so wait
 * until the delivered response finishes and cancel the body only if nothing is reading it then. After `clone()`, only
 * the branch that the answer doesn't use is canceled.
 */
function discardDownstream(downstream: Promise<Response> | undefined, finished: AbortSignal, answer?: Response) {
  void downstream?.then(
    ({ body }) => {
      if (!body || body === answer?.body) return

      const cancel = () => {
        if (!body.locked) void body.cancel().catch(() => {})
      }

      if (!answer?.body || finished.aborted) cancel()
      else finished.addEventListener('abort', cancel, { once: true })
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
  finished: AbortSignal,
  report: (error: unknown) => void,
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

  /** `fromMiddleware` is false for a 500 page that Waypoint made, which can't read the downstream body. */
  function answer(response: Response, fromMiddleware: boolean) {
    discardDownstream(nextResponse, finished, fromMiddleware ? response : undefined)
    return response
  }

  let result: unknown

  try {
    const output: unknown = step(next)
    result = output instanceof Promise ? await waitForStep(output, signal) : output
  } catch (error) {
    // recover() rethrows an abort. The aborted request sends nothing, so it discards the downstream response too.
    if (signal.aborted) discardDownstream(nextResponse, finished)
    return answer(recover(error, signal, report), error instanceof Response)
  } finally {
    settled = true
  }

  if (result === undefined) return nextResponse ?? downstream()
  if (!(result instanceof Response)) {
    return answer(recover(new TypeError('Middleware must return a Response or nothing.'), signal, report), false)
  }

  return answer(copyResponse(result, report), true)
}

/** The final step answers like middleware does: a thrown Response is used, and other errors become a 500 page. */
function runLast(
  last: Downstream,
  signal: AbortSignal,
  report: (error: unknown) => void,
): Response | Promise<Response> {
  try {
    const response = last()
    return response instanceof Promise ? response.catch((error: unknown) => recover(error, signal, report)) : response
  } catch (error) {
    return recover(error, signal, report)
  }
}

/**
 * Run `steps` in order around `last`. `signal` is the incoming request's signal: every wait races it, because the
 * response's signal also aborts when an answer that didn't wait for `next()` ends, and that isn't a cancellation.
 * Without steps, `last` runs directly, so a synchronous `last` still answers synchronously. `finished` is the response's
 * signal, which aborts when the delivered body ends or the caller disconnects.
 */
export function runMiddleware(
  steps: readonly MiddlewareStep[],
  last: Downstream,
  signal: AbortSignal,
  finished: AbortSignal,
  report: ReportFailure = logFailure,
  applyCachePolicy?: (response: Response) => Response,
): Response | Promise<Response> {
  // Each next() receives the policy required by the request, even if a deeper layer replaced the headers.
  function run(index: number): Response | Promise<Response> {
    const response = dispatch(index)
    if (!applyCachePolicy) return response

    return response instanceof Promise ? response.then(applyCachePolicy) : applyCachePolicy(response)
  }

  function dispatch(index: number): Response | Promise<Response> {
    // Nothing runs after an abort, so no loader starts late.
    signal.throwIfAborted()

    if (index === steps.length) {
      return runLast(last, signal, (error) => {
        // Middleware may have finished its own response while next() was still reading the request body.
        if (!finished.aborted || error !== finished.reason) report(error, { phase: 'request' })
      })
    }

    // Only the end of the chain runs `last`. A missing step fails closed, so it can't skip later authorization.
    const step = steps[index]
    const reportStep = (error: unknown) =>
      report(error, step?.file ? { phase: 'middleware', file: step.file } : { phase: 'middleware' })
    if (typeof step !== 'function')
      return recover(new TypeError(`Middleware step ${index} is not a function.`), signal, reportStep)

    return runStep(step, () => run(index + 1), signal, finished, reportStep)
  }

  return run(0)
}
