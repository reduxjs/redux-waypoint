import type { DocumentContextValue } from './document-context'
import type { DocumentContent, FlightDelivery, RenderHtml, StoreFactory } from './model'

import { createFromReadableStream, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'
import { use } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { injectRSCPayload } from 'rsc-html-stream/server'

import { createDocumentContext } from './document-context'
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

/** Render HTML from Flight and include the same bytes in the page so the browser can hydrate what SSR rendered. */
export function createDocumentRenderer(createStore: StoreFactory): RenderHtml {
  return async (flight, { slots, signal, onError, onAllReady }) => {
    const [ssrFlight, inlineFlight] = flight.tee()
    let delivery: Promise<FlightDelivery> | undefined
    let documentContent: Promise<DocumentContent> | undefined
    let context: DocumentContextValue | undefined

    /** Decode the document once and reuse it when React retries a suspended render. */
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
