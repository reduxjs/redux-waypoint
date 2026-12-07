import type { ComponentFrameWriter } from './component-frames'
import type { DocumentStore, RenderHtml } from './model'

/**
 * SSR visits the same Flight tree the browser receives. Return the browser's stream immediately so a slow
 * component can show Pending. SSR can finish before Flight does, for example when a layout omits a child.
 */
export function discoverNavigationComponents(
  flight: ReadableStream<Uint8Array>,
  frames: ComponentFrameWriter | undefined,
  store: DocumentStore,
  requestSignal: AbortSignal,
  renderHtml: RenderHtml,
  finishRefresh?: (successful: boolean) => void,
  shownFrames: readonly string[] = [],
) {
  const [browser, discovery] = flight.tee()
  const finished = new AbortController()
  const signal = AbortSignal.any([requestSignal, finished.signal])

  // The decoder locks its input. A separate pipe lets us release this copy on completion or error,
  // including when the SSR entry fails to load before it starts reading.
  const input = discovery.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal })

  let successful = true
  function reportPresentationFailure() {
    successful = false
  }

  function finish() {
    frames?.close()
    finishRefresh?.(successful && !signal.aborted)
    finishRefresh = undefined
  }

  function report(error: unknown) {
    reportPresentationFailure()
    if (!signal.aborted) console.error(error)
  }

  async function render() {
    signal.addEventListener('abort', finish, { once: true })

    try {
      signal.throwIfAborted()

      const html = await renderHtml(input, {
        store,
        reachComponent: frames?.reach ?? (() => {}),
        shownFrames,
        reportPresentationFailure,
        signal,
        onError: report,
        onAllReady: finish,
      })

      await html.pipeTo(new WritableStream(), { signal })
    } catch (error) {
      report(error)
    } finally {
      signal.removeEventListener('abort', finish)
      finish()
      finished.abort()
    }
  }

  void render()
  return browser
}
