import { discardResponse } from '../modules/response'

/** Stop waiting on abort. The action or loader may still finish later, so keep its rejection handler attached. */
export function waitForRequestWork<Value>(work: Promise<Value>, signal: AbortSignal) {
  let stopWaiting: () => void

  const waiting = new Promise<Value>((resolve, reject) => {
    stopWaiting = () => reject(signal.reason)
    signal.addEventListener('abort', stopWaiting, { once: true })

    void work.then(resolve, reject)

    if (signal.aborted) stopWaiting()
  })

  return waiting.finally(() => signal.removeEventListener('abort', stopWaiting))
}

/** Stop waiting when the request is aborted. A Response returned after cancellation is never sent. */
export function waitForResponse<Result>(output: Promise<Result>, signal: AbortSignal) {
  const cancelLateResponse = (late: unknown) => {
    if (late instanceof Response) discardResponse(late, signal.reason)
  }

  return waitForRequestWork(output, signal).catch((error: unknown) => {
    if (signal.aborted) void output.then(cancelLateResponse, () => {})
    throw error
  })
}
