/// <reference types="vite/client" />

import type { Delivery } from '../shared/delivery'
import type { BrowserDocumentContext } from '../shared/document-context'
import type { DocumentContent, StoreFactory } from '../shared/flight-model'

import { NavigationProvider } from '@reduxjs/waypoint/internal/navigation'
import { useEffect } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { rscStream } from 'rsc-html-stream/client'

import { inlineFlightInput, receiveDocument } from '../shared/document-context'
import { DocumentProvider } from '../shared/presentation'
import { isNavigating } from '../shared/route-actions'
import { createComponentLoads, createShownComponents } from './component-loading'
import { decodeDelivery, decodeFlight } from './flight-decoder'
import { watchModuleLoads } from './module-loads'
import { createNavigationController } from './navigation'

/** Use the Flight data embedded in the HTML to hydrate the page and enable navigation. */
export async function hydrateDocument({ createStore }: { createStore: StoreFactory }) {
  watchModuleLoads()
  const initialDeliveryController = new AbortController()

  try {
    const { content, updates } = await decodeDelivery(inlineFlightInput(rscStream, initialDeliveryController.signal))

    const model = await decodeFlight<DocumentContent>(content)
    const initial = receiveDocument(
      { ...model, updates },
      {
        mode: 'browser',
        createStore,
        signal: initialDeliveryController.signal,
        onError: reportError,
      },
    )
    const store = await initial.store

    const { attributes } = model
    const shown = createShownComponents()
    const navigation = createNavigationController(store, render, initialDeliveryController, shown.refreshHeader)

    /** Keep the navigation controller and document store mounted when the destination changes. */
    function Application({ context }: { context: BrowserDocumentContext }) {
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
          <DocumentProvider context={context} />
        </NavigationProvider>
      )
    }

    function pageContext(delivery: Delivery, pageIdentity: object): BrowserDocumentContext {
      return {
        mode: 'browser',
        attributes,
        store,
        showComponent: shown.show,
        pageIdentity,
        delivery: { ...delivery, components: createComponentLoads(store, delivery.signal, navigation.controller) },
      }
    }

    function render(delivery: Delivery, pageIdentity: object) {
      reactRoot.render(<Application context={pageContext(delivery, pageIdentity)} />)
    }

    const context = pageContext(initial.delivery, navigation.controller.currentVisit())
    const reactRoot = hydrateRoot(document, <Application context={context} />)
  } catch (error) {
    initialDeliveryController.abort(error)
    throw error
  }
}
