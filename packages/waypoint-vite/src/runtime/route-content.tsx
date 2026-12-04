import type { MatchedDocument } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { DocumentSlots } from './document-slots'
import type { ClientViews } from './model'

import { RouteLocationProvider } from '@reduxjs/waypoint/internal/navigation'
import { originalFields } from '@reduxjs/waypoint/internal/server'
import { createElement, Suspense } from 'react'

import { createFlightRecordEncoder, encodeRouteInputs, publicModuleError } from './model'
import { BoundaryView, PendingSlot, Presented, RouteSlot, ModuleView } from './presentation'
import { NavigationFailure } from './selection-boundary'

type MatchedRoute = MatchedDocument['routes'][number]

/**
 * Flight can suspend this server component independently inside a client layout's children.
 * Only React in the browser knows whether that layout will actually render the slot.
 */
function NavigationView({ render }: { render: () => ReactNode }) {
  return render()
}

/**
 * Render the matched chain from its innermost route outward. In a document, each view is a slot that
 * SSR requests on demand. In a navigation, each view is a server component that suspends independently.
 *
 * Slot IDs identify positions in this request's chain. React keys identify the manifest node
 * and its path bindings across visits. Both document and navigation views use the same positions.
 */
export function renderRouteChain(
  { routes, store, waitForChange }: MatchedDocument,
  views: ClientViews,
  slots?: DocumentSlots,
) {
  const encodeRecord = createFlightRecordEncoder()

  // Only SSR waits for a ready Error owner's whole region before revealing the owner.
  const presentationScope = slots ? 'region' : 'module'

  /** Document views hydrate from the server state they rendered with. Navigation views read the browser store. */
  function documentSnapshot() {
    return slots ? store.getState() : undefined
  }

  /** Render a failed route's owning Error view, or a plain Internal Server Error heading without one. */
  function renderFailure(id: number, route: MatchedRoute) {
    const { boundary } = route.owner
    const snapshot = documentSnapshot()

    if (boundary && views.has(boundary.file)) {
      return (
        <BoundaryView
          id={id}
          component={boundary.component}
          snapshot={snapshot}
          inputs={encodeRouteInputs(boundary.inputs, encodeRecord)}
          failed
        />
      )
    }

    const view = boundary ? (
      createElement(boundary.component, { ...boundary.inputs, error: publicModuleError() })
    ) : (
      <h1>Internal Server Error</h1>
    )

    return (
      <Presented id={id} slot="view" snapshot={snapshot}>
        {view}
      </Presented>
    )
  }

  /** Render a route's view with its loaded fields or its failure fallback, suspending while it loads. */
  function renderModule(id: number, route: MatchedRoute, children: ReactNode) {
    const outcome = route.present(presentationScope)
    if (outcome.status === 'pending') throw waitForChange()

    if (outcome.status === 'failed') {
      const fallback = renderFailure(id, route)

      // Without its own Error, a navigated route reports its owner's fallback to the enclosing boundary,
      // which shows it only if the client layout renders this position.
      if (!slots && !route.module.Error) return <NavigationFailure fallback={fallback} />

      return fallback
    }

    const clientView = views.get(route.file)

    if (!clientView) {
      return (
        <Presented id={id} slot="view" snapshot={documentSnapshot()} ownsErrors={!!route.module.Error}>
          {createElement(route.module.default, { ...outcome.fields, ...route.inputs, children })}
        </Presented>
      )
    }

    // A view with a selector hydrates from the state its selection was computed against.
    const snapshot = slots && route.module.select ? outcome.state : documentSnapshot()

    return (
      <ModuleView
        id={id}
        component={route.module.default}
        select={clientView.select}
        file={route.file}
        Error={route.module.Error}
        data={encodeRecord(outcome.fields.data)}
        loaderData={encodeRecord(outcome.fields.loaderData, () => originalFields(outcome.record))}
        inputs={encodeRouteInputs(route.inputs, encodeRecord)}
        snapshot={snapshot}
      >
        {children}
      </ModuleView>
    )
  }

  /** Wrap a route's content in a Suspense boundary showing its Pending view, when it has one. */
  function withPending(id: number, route: MatchedRoute, content: ReactNode) {
    const Pending = route.module.Pending
    if (!Pending) return content

    const hasClientView = views.has(route.file)

    /** Render the route's Pending view as a client boundary view or as server-rendered content. */
    const renderPending = () => {
      if (hasClientView) {
        return (
          <BoundaryView
            id={id}
            component={Pending}
            snapshot={store.getState()}
            inputs={encodeRouteInputs(route.inputs, encodeRecord)}
            failed={false}
          />
        )
      }

      return (
        <Presented id={id} slot="pending" snapshot={documentSnapshot()}>
          {createElement(Pending, route.inputs)}
        </Presented>
      )
    }

    // A navigation to a server-only route carries the fallback rendered here. A route with a client view
    // renders its Pending in the browser, including after the stream closes.
    const fallback =
      !slots && !hasClientView ? (
        <NavigationView render={renderPending} />
      ) : (
        <PendingSlot
          initial={slots && <RouteSlot {...slots.register(id, 'pending', renderPending)} />}
          component={hasClientView ? Pending : undefined}
          inputs={encodeRouteInputs(route.inputs, encodeRecord)}
        />
      )

    return <Suspense fallback={fallback}>{content}</Suspense>
  }

  /** Place a route's view in a document slot or in a navigation view that suspends independently. */
  function viewSlot(id: number, renderView: () => ReactNode) {
    if (slots) return <RouteSlot {...slots.register(id, 'view', renderView)} />

    return (
      <RouteSlot>
        <NavigationView render={renderView} />
      </RouteSlot>
    )
  }

  return routes.reduceRight<ReactNode>((children, route, id) => {
    const content = viewSlot(id, () => renderModule(id, route, children))

    return (
      <RouteLocationProvider key={route.key} location={route.location}>
        {withPending(id, route, content)}
      </RouteLocationProvider>
    )
  }, null)
}
