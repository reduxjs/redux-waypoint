/** Let a test decide exactly when loader or selector work settles. */
export function deferred<Value>() {
  let resolve!: (value: Value) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<Value>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })

  return { promise, resolve, reject }
}

/** Consume the shell through a visible marker, then resume the same reader for later HTML. */
export function readDocument(response: Response) {
  if (!response.body) throw new Error('Expected a document body')

  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()

  return async (marker?: string) => {
    let html = ''

    while (!marker || !html.includes(marker)) {
      const { done, value } = await reader.read()

      if (done) {
        if (marker) throw new Error(`Document ended before "${marker}": ${html}`)
        break
      }

      html += value
    }

    return html
  }
}
