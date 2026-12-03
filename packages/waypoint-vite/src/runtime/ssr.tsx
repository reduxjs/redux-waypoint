import type { RenderLifetime } from '@reduxjs/waypoint/internal/server'

import type { DocumentContextValue } from './document-context'
import type { FlightDocument, ServerSlots, StoreFactory } from './model'

import { createFromReadableStream, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'
import { use } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { injectRSCPayload } from 'rsc-html-stream/server'

import { createDocumentContext } from './document-context'
import { DocumentProvider } from './presentation'

/** React can announce an empty root fallback before it has a document preamble.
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

export function createDocumentRenderer(createStore: StoreFactory) {
  return async (flight: ReadableStream<Uint8Array>, slots: ServerSlots, lifetime: RenderLifetime) => {
    const [server, browser] = flight.tee()
    let payload: Promise<FlightDocument> | undefined
    let context: DocumentContextValue | undefined

    function Document() {
      // Start the Flight decoder with React DOM's resource preload dispatcher installed.
      const model = use((payload ??= createFromReadableStream<FlightDocument>(server)))

      context ??= createDocumentContext(createStore, model, lifetime.onError, lifetime.signal, slots)

      return <DocumentProvider context={context}>{model.root}</DocumentProvider>
    }

    function finish() {
      slots.finish()
      lifetime.finish()
      lifetime.signal.removeEventListener('abort', finish)
    }

    lifetime.signal.addEventListener('abort', finish, { once: true })

    try {
      const stream = await renderToReadableStream(<Document />, {
        signal: lifetime.signal,
        onError: lifetime.onError,
        bootstrapScriptContent: `import(${JSON.stringify(getClientEntryUrl())})`,
      })

      void stream.allReady.then(finish, finish)

      const html = await waitForPreamble(stream, lifetime.onError)
      return html.pipeThrough(injectRSCPayload(browser))
    } catch (error) {
      finish()
      throw error
    }
  }
}
