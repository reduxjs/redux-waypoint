/// <reference types="vite/client" />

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
import { watchModuleLoads } from './module-loads'
import { createNavigationController } from './navigation'
import { DocumentProvider } from './presentation'
import { isNavigating } from './route-actions'

/** Use the Flight data embedded in the HTML to hydrate the page and enable navigation. */
export async function hydrateDocument(createStore: StoreFactory) {
  watchModuleLoads()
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

    const shown = createShownComponents()
    const navigation = createNavigationController(store, render, initialDelivery, shown.refreshHeader)
    initialContext.components = createComponentLoads(store, initialDelivery.signal, navigation.controller)
    initialContext.showComponent = shown.show

    /** Keep the navigation controller and document store mounted when the destination changes. */
    function Application({ root, context }: { root: ReactNode; context: DocumentContextValue }) {
      useEffect(() => {
        const unmount = navigation.mount()
        const hot = import.meta.hot
        if (!hot) return unmount

        function serverUpdated() {
          // A navigation may already have read the old code. Let it finish, then refresh the page that commits,
          // just as for a server mutation. Otherwise a new edit can supersede a refresh still reading the old code.
          const { controller } = navigation
          if (isNavigating(controller)) void controller.revalidateAfterAction()
          else void controller.revalidate()
        }

        hot.on('rsc:update', serverUpdated)
        return () => {
          hot.off('rsc:update', serverUpdated)
          unmount()
        }
      }, [])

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
      const components = createComponentLoads(store, signal, navigation.controller)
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
