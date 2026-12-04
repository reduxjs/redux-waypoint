import type { ReactNode } from 'react'

import type { DocumentContent, FlightDelivery, StoreFactory } from './model'

import { NavigationProvider } from '@reduxjs/waypoint/internal/navigation'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'
import { useEffect } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { rscStream } from 'rsc-html-stream/client'

import { createDocumentContext, inlineFlightInput } from './document-context'
import { createNavigationController } from './navigation'
import { DocumentProvider } from './presentation'

export async function hydrateDocument(createStore: StoreFactory) {
  const initial = new AbortController()
  try {
    const { content, updates } = await createFromReadableStream<FlightDelivery>(
      inlineFlightInput(rscStream, initial.signal),
    )

    const model = await createFromReadableStream<DocumentContent>(content)
    const context = createDocumentContext(createStore, { ...model, updates }, reportError, initial.signal)
    const store = await context.store

    const navigation = createNavigationController(store, render, initial)

    function Application({ content }: { content: ReactNode }) {
      useEffect(navigation.mount, [])

      return (
        <NavigationProvider controller={navigation.controller}>
          <DocumentProvider context={context} browserStore={store}>
            {content}
          </DocumentProvider>
        </NavigationProvider>
      )
    }

    function render(content: ReactNode) {
      root.render(<Application content={content} />)
    }

    const root = hydrateRoot(document, <Application content={model.root} />)
  } catch (error) {
    initial.abort(error)
    throw error
  }
}
