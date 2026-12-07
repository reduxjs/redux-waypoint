import type { DocumentContextValue } from './document-context'
import type {
  ComponentDiscovery,
  DocumentContent,
  FlightDelivery,
  FlightDestination,
  RenderHtml,
  StoreFactory,
} from './model'

import { createDocumentReader } from '@reduxjs/waypoint/internal/selection'
import { createFromReadableStream, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'
import { use } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { injectRSCPayload } from 'rsc-html-stream/server'

import { readComponentFrames } from './component-frames'
import { createDocumentContext } from './document-context'
import { createFlightRecordDecoder } from './model'
import { DocumentProvider } from './presentation'
import { DiscoveryFailure } from './selection-boundary'

/**
 * React can announce an empty root fallback before it has a document preamble.
 * Wait for the first HTML bytes before committing the status, keeping those bytes in the response.
 */
async function waitForPreamble(stream: ReadableStream<Uint8Array>, onError: (error: unknown) => void) {
  const [probe, html] = stream.tee()
  const reader = probe.getReader()

  try {
    await reader.read()
    return html
  } finally {
    void reader.cancel().catch(onError)
  }
}

/** A layout may first render its children after a loader has dispatched. Discover those children with
 * the current request store. The resulting HTML is discarded, so there is no hydration snapshot to replay.
 */
async function renderDiscovery(
  flight: ReadableStream<Uint8Array>,
  {
    store,
    reachComponent,
    shownFrames = [],
    signal,
    onError,
    onAllReady,
    reportPresentationFailure,
  }: ComponentDiscovery,
) {
  signal.throwIfAborted()

  const reader = createDocumentReader()
  signal.addEventListener('abort', reader.observeStore(store), { once: true })

  let destination: Promise<FlightDestination> | undefined
  let context: DocumentContextValue | undefined

  function Destination() {
    const model = use((destination ??= createFromReadableStream<FlightDestination>(flight)))

    context ??= {
      discoveringComponents: true,
      store: Promise.resolve(store),
      reader,
      decodeRecord: createFlightRecordDecoder(),
      reachComponent,
      readComponent: model.components && readComponentFrames(model.components, signal, onError).read,
    }

    return (
      <DiscoveryFailure.Provider value={reportPresentationFailure}>
        <DocumentProvider context={context}>
          {model.root}
          {shownFrames.map((key) => (
            <ShownFrame key={key} read={context!.readComponent} frameKey={key} />
          ))}
        </DocumentProvider>
      </DiscoveryFailure.Provider>
    )
  }

  const html = await renderToReadableStream(<Destination />, { signal, onError })
  void html.allReady.then(onAllReady, onAllReady)

  return html
}

/**
 * A refresh names the components the page shows, which may live outside the route tree, for example behind browser
 * state. Rendering their frames keeps discovery open until their content is ready, so the refresh commits with it.
 */
function ShownFrame({ read, frameKey }: { read: DocumentContextValue['readComponent']; frameKey: string }) {
  return read?.(frameKey, true)
}

/** Render HTML from Flight and include the same bytes in the page so the browser can hydrate what SSR rendered. */
export function createDocumentRenderer(createStore: StoreFactory): RenderHtml {
  return async (flight, options) => {
    if ('reachComponent' in options) return renderDiscovery(flight, options)

    const { slots, signal, onError, onAllReady, complete } = options
    const [ssrFlight, inlineFlight] = flight.tee()
    let delivery: Promise<FlightDelivery> | undefined
    let documentContent: Promise<DocumentContent> | undefined
    let context: DocumentContextValue | undefined

    function Document() {
      // Start the Flight decoder with React DOM's resource preload dispatcher installed.
      const { content, updates } = use((delivery ??= createFromReadableStream<FlightDelivery>(ssrFlight)))
      const model = use((documentContent ??= createFromReadableStream<DocumentContent>(content)))

      context ??= createDocumentContext(createStore, { ...model, updates }, onError, signal, slots)

      return <DocumentProvider context={context}>{model.root}</DocumentProvider>
    }

    const stream = await renderToReadableStream(<Document />, {
      signal,
      onError,
      bootstrapScriptContent: `import(${JSON.stringify(getClientEntryUrl())})`,
      // React moves a large finished boundary out of place, where only a script can reveal it. Keep those in place.
      // React still moves out a boundary with an eager image inside a <ViewTransition>, and no option prevents that.
      ...(complete && { progressiveChunkSize: Number.POSITIVE_INFINITY }),
    })

    void stream.allReady.then(onAllReady, onAllReady)

    // Before anything is read, React can write each boundary's content in place of its fallback, as it does for
    // crawlers. A failure surfaces when the stream is read.
    if (complete) await stream.allReady.catch(() => {})

    const html = await waitForPreamble(stream, onError)
    return html.pipeThrough(injectRSCPayload(inlineFlight))
  }
}
