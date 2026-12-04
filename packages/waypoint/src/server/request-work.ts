/**
 * Stop waiting when the request or selection ends. The application's validation or loader
 * work may still settle later, and its rejection stays observed.
 */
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
