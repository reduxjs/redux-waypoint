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

/** Hydrate the server-rendered document from its inline Flight payload and start client navigation. */
export async function hydrateDocument(createStore: StoreFactory) {
  const initialDelivery = new AbortController()

  try {
    const { content, updates } = await createFromReadableStream<FlightDelivery>(
      inlineFlightInput(rscStream, initialDelivery.signal),
    )

    const model = await createFromReadableStream<DocumentContent>(content)
    const context = createDocumentContext(createStore, { ...model, updates }, reportError, initialDelivery.signal)
    const store = await context.store

    const navigation = createNavigationController(store, render, initialDelivery)

    /** Renders a document root inside the navigation and document providers. */
    function Application({ root }: { root: ReactNode }) {
      useEffect(navigation.mount, [])

      return (
        <NavigationProvider controller={navigation.controller}>
          <DocumentProvider context={context} browserStore={store}>
            {root}
          </DocumentProvider>
        </NavigationProvider>
      )
    }

    /** Show a committed destination's root. Navigation renders only after hydration creates the React root below. */
    function render(root: ReactNode) {
      reactRoot.render(<Application root={root} />)
    }

    const reactRoot = hydrateRoot(document, <Application root={model.root} />)
  } catch (error) {
    initialDelivery.abort(error)
    throw error
  }
}
