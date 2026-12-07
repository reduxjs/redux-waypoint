import type { ReactNode } from 'react'

import type { DocumentContextValue } from './document-context'
import type { DocumentContent, FlightDelivery, StoreFactory } from './model'

import { NavigationProvider } from '@reduxjs/waypoint/internal/navigation'
import { createDocumentReader } from '@reduxjs/waypoint/internal/selection'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'
import { useEffect } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { rscStream } from 'rsc-html-stream/client'

import { createComponentLoads, createShownComponents } from './component-loading'
import { createDocumentContext, inlineFlightInput } from './document-context'
import { createNavigationController } from './navigation'
import { DocumentProvider } from './presentation'

/** Use the Flight data embedded in the HTML to hydrate the page and enable navigation. */
export async function hydrateDocument(createStore: StoreFactory) {
  const initialDelivery = new AbortController()

  try {
    const { content, updates } = await createFromReadableStream<FlightDelivery>(
      inlineFlightInput(rscStream, initialDelivery.signal),
    )

    const model = await createFromReadableStream<DocumentContent>(content)
    const initialContext = createDocumentContext(
      createStore,
      { ...model, updates },
      reportError,
      initialDelivery.signal,
    )
    let pageIdentity = {}
    initialContext.pageIdentity = pageIdentity
    const store = await initialContext.store

    // A component's request answers with a redirect when middleware sends the page elsewhere.
    const follow = (href: string) => navigation.controller.navigate(href, false)
    const shown = createShownComponents()
    initialContext.components = createComponentLoads(store, initialDelivery.signal, follow)
    initialContext.showComponent = shown.show

    const navigation = createNavigationController(store, render, initialDelivery, shown.refreshHeader)

    /** Keep the navigation controller and document store mounted when the destination changes. */
    function Application({ root, context }: { root: ReactNode; context: DocumentContextValue }) {
      useEffect(navigation.mount, [])

      return (
        <NavigationProvider controller={navigation.controller}>
          <DocumentProvider context={context} browserStore={store}>
            {root}
          </DocumentProvider>
        </NavigationProvider>
      )
    }

    /** Navigation reuses the React root created during hydration. The delivery's signal ends its component requests. */
    function render(
      root: ReactNode,
      readComponent: DocumentContextValue['readComponent'],
      revalidating: boolean,
      updates: DocumentContextValue['updates'],
      signal: AbortSignal,
    ) {
      if (!revalidating) pageIdentity = {}
      const components = createComponentLoads(store, signal, follow)
      const context = {
        ...initialContext,
        pageIdentity,
        reader: createDocumentReader(),
        readComponent,
        updates,
        components,
      }

      reactRoot.render(<Application root={root} context={context} />)
    }

    const reactRoot = hydrateRoot(document, <Application root={model.root} context={initialContext} />)
  } catch (error) {
    initialDelivery.abort(error)
    throw error
  }
}
