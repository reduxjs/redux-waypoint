/** Stop waiting when the request or selection ends. Application-owned validation or
 * loader work can settle later; its rejection stays observed.
 */
export function waitForRequestWork<Value>(work: Promise<Value>, signal: AbortSignal) {
  let abort: () => void
  const waiting = new Promise<Value>((resolve, reject) => {
    abort = () => reject(signal.reason)
    signal.addEventListener('abort', abort, { once: true })
    void work.then(resolve, reject)
    if (signal.aborted) abort()
  })

  return waiting.finally(() => signal.removeEventListener('abort', abort))
}
