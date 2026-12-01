import type { FlightDocument, StoreFactory } from './model'

import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'
import { hydrateRoot } from 'react-dom/client'
import { rscStream } from 'rsc-html-stream/client'

import { createDocumentContext, DocumentProvider } from './presentation'

export async function hydrateDocument(createStore: StoreFactory) {
  const { root, snapshot } = await createFromReadableStream<FlightDocument>(rscStream)
  const context = createDocumentContext(createStore, snapshot)
  hydrateRoot(document, <DocumentProvider context={context}>{root}</DocumentProvider>)
}
