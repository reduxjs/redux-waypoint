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
  { store, reachComponent, signal, onError, onAllReady }: ComponentDiscovery,
) {
  signal.throwIfAborted()

  const reader = createDocumentReader()
  signal.addEventListener('abort', reader.observeStore(store), { once: true })

  let destination: Promise<FlightDestination> | undefined
  let context: DocumentContextValue | undefined

  function Destination() {
    const model = use((destination ??= createFromReadableStream<FlightDestination>(flight)))
    if (!model.components) throw new Error('Expected component frames during navigation discovery.')

    context ??= {
      discoveringComponents: true,
      store: Promise.resolve(store),
      reader,
      decodeRecord: createFlightRecordDecoder(),
      reachComponent,
      readComponent: readComponentFrames(model.components, signal, onError),
    }

    return <DocumentProvider context={context}>{model.root}</DocumentProvider>
  }

  const html = await renderToReadableStream(<Destination />, { signal, onError })
  void html.allReady.then(onAllReady, onAllReady)

  return html
}

/** Render HTML from Flight and include the same bytes in the page so the browser can hydrate what SSR rendered. */
export function createDocumentRenderer(createStore: StoreFactory): RenderHtml {
  return async (flight, options) => {
    if ('reachComponent' in options) return renderDiscovery(flight, options)

    const { slots, signal, onError, onAllReady } = options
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
    })

    void stream.allReady.then(onAllReady, onAllReady)

    const html = await waitForPreamble(stream, onError)
    return html.pipeThrough(injectRSCPayload(inlineFlight))
  }
}
