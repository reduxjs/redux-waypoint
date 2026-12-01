import type { RenderLifetime } from '@reduxjs/waypoint/internal/server'

import type { FlightDocument, ServerPresentation, StoreFactory } from './model'

import { createFromReadableStream, getClientEntryUrl } from '@vitejs/plugin-rsc/ssr'
import { use } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { injectRSCPayload } from 'rsc-html-stream/server'

import { createDocumentContext, DocumentProvider } from './presentation'

export function createDocumentRenderer(createStore: StoreFactory) {
  return async (flight: ReadableStream<Uint8Array>, presentation: ServerPresentation, lifetime: RenderLifetime) => {
    const [server, browser] = flight.tee()
    let payload: Promise<FlightDocument> | undefined
    let context: ReturnType<typeof createDocumentContext> | undefined
    function Document() {
      // Start the Flight decoder with React DOM's resource preload dispatcher installed.
      const { root, snapshot } = use((payload ??= createFromReadableStream<FlightDocument>(server)))
      context ??= createDocumentContext(createStore, snapshot, presentation)
      return <DocumentProvider context={context}>{root}</DocumentProvider>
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
      return stream.pipeThrough(injectRSCPayload(browser))
    } catch (error) {
      finish()
      throw error
    }
  }
}
