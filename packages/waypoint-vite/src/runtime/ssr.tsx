import type { RenderLifetime } from '@reduxjs/waypoint/internal/server'

import type { DocumentContextValue } from './document-context'
import type { FlightDocument, ServerPresentation, StoreFactory } from './model'

import { createFromReadableStream, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'
import { use } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { injectRSCPayload } from 'rsc-html-stream/server'

import { createDocumentContext } from './document-context'
import { DocumentProvider } from './presentation'

export function createDocumentRenderer(createStore: StoreFactory) {
  return async (flight: ReadableStream<Uint8Array>, presentation: ServerPresentation, lifetime: RenderLifetime) => {
    const [server, browser] = flight.tee()
    let payload: Promise<FlightDocument> | undefined
    let context: DocumentContextValue | undefined

    function Document() {
      // Start the Flight decoder with React DOM's resource preload dispatcher installed.
      const model = use((payload ??= createFromReadableStream<FlightDocument>(server)))

      context ??= createDocumentContext(createStore, model, lifetime.onError, lifetime.signal, presentation)

      return <DocumentProvider context={context}>{model.root}</DocumentProvider>
    }

    function finish() {
      presentation.finish()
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

      // React can announce an empty root fallback before it has a document preamble.
      // Commit the HTTP status only when the first HTML bytes are available.
      const [start, html] = stream.tee()
      const reader = start.getReader()

      try {
        await reader.read()
      } finally {
        void reader.cancel().catch(lifetime.onError)
      }

      return html.pipeThrough(injectRSCPayload(browser))
    } catch (error) {
      finish()
      throw error
    }
  }
}
