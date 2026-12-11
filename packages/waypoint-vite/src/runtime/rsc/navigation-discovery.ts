import type { ComponentFrameWriter } from '../shared/component-frames'
import type { DocumentStore, RenderHtml } from '../shared/flight-model'

/** What the browser waits for SSR to finish. */
type DiscoveryResults = {
  reportError(error: unknown): void
  /** Runs once, when React has rendered the destination's shell or discovery ends without it. */
  finishShell(componentFrames: readonly string[]): void
  /** The frames of the components SSR reaches. Discovery closes them once React has rendered every view. */
  frames?: ComponentFrameWriter | undefined
  /** Runs once a refresh's tree has rendered, with whether all of its views rendered successfully. */
  finishRefresh?: ((successful: boolean) => void) | undefined
}

/**
 * SSR visits the same Flight tree the browser receives. Return the browser's stream immediately so a slow
 * component can show Pending. SSR can finish before Flight does, for example when a layout omits a child.
 *
 * React writes the first HTML bytes once everything above the destination's first Pending or Suspense boundary has
 * rendered. That is the shell the browser waits for. Discovery continues past it only for component frames or a
 * refresh.
 */
export function discoverNavigationComponents(
  flight: ReadableStream<Uint8Array>,
  store: DocumentStore,
  pageSignal: AbortSignal,
  renderHtml: RenderHtml,
  { finishShell, frames, finishRefresh, reportError }: DiscoveryResults,
) {
  const [browser, discovery] = flight.tee()
  const finished = new AbortController()
  const discoverySignal = AbortSignal.any([pageSignal, finished.signal])

  // The decoder locks its input. A separate pipe lets us release this copy on completion or error,
  // including when the SSR entry fails to load before it starts reading.
  const input = discovery.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal: discoverySignal })

  let successful = true
  function reportPresentationFailure() {
    successful = false
  }

  // Reaching a component starts its loader. Only a frame SSR actually read can be needed by the shell.
  const componentFrames = new Set<string>()
  let shellFinished = false
  function reportShell() {
    if (shellFinished) return

    shellFinished = true
    finishShell([...componentFrames])
    componentFrames.clear()
  }

  // React writes HTML more than once when discovery continues past the shell.
  function shellRendered() {
    reportShell()
    if (!frames && !finishRefresh) finished.abort()
  }

  function finish() {
    reportShell()
    frames?.close()
    finishRefresh?.(successful && !discoverySignal.aborted)
    finishRefresh = undefined
  }

  function report(error: unknown) {
    reportPresentationFailure()
    if (!discoverySignal.aborted) reportError(error)
  }

  async function render() {
    discoverySignal.addEventListener('abort', finish, { once: true })

    try {
      discoverySignal.throwIfAborted()

      const html = await renderHtml(input, {
        mode: 'discovery',
        store,
        reachComponent: frames?.reach ?? (() => {}),
        usedComponentFrame(key) {
          if (!shellFinished) componentFrames.add(key)
        },
        reportPresentationFailure,
        signal: discoverySignal,
        onError: report,
        onAllReady: finish,
      })

      await html.pipeTo(new WritableStream({ write: shellRendered }), { signal: discoverySignal })
    } catch (error) {
      report(error)
    } finally {
      discoverySignal.removeEventListener('abort', finish)
      finish()
      finished.abort()
    }
  }

  void render()
  return browser
}
