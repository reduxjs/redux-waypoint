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
 * Start with the innermost route and wrap it in each parent. For a document, SSR requests a slot when a layout
 * renders its children. During navigation, each reached view can suspend on its own. Slot IDs are positions in
 * this request. React keys use the route node and its matched path so layouts can persist across visits.
 */
export function renderRouteChain(
  { routes, store, waitForChange }: MatchedDocument,
  views: ClientViews,
  slots?: DocumentSlots,
) {
  const encodeRecord = createFlightRecordEncoder()

  // SSR waits for errors a boundary would need to show before sending its HTML. Navigation can check each module
  // as it's reached.
  const presentationScope = slots ? 'region' : 'module'

  /** Use the server's Redux snapshot for hydration. After navigation, the view uses the live browser store. */
  function documentSnapshot() {
    return slots ? store.getState() : undefined
  }

  /** Use the nearest route Error view, or a generic 500 heading if the route has no error boundary. */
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

  /** Render the selected data, suspend if the module still needs data, or show the appropriate Error view. */
  function renderModule(id: number, route: MatchedRoute, children: ReactNode) {
    const outcome = route.present(presentationScope)
    if (outcome.status === 'pending') throw waitForChange()

    if (outcome.status === 'failed') {
      const fallback = renderFailure(id, route)

      // On navigation, report an inherited error when the layout actually renders this child. An omitted child
      // shouldn't replace the layout.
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

    // Use the snapshot the selector read so selected props and Redux hooks agree during hydration.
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

  /** Give a route with a Pending export its own Suspense fallback. */
  function withPending(id: number, route: MatchedRoute, content: ReactNode) {
    const Pending = route.module.Pending
    if (!Pending) return content

    const hasClientView = views.has(route.file)

    /** A client-capable route can render Pending in either environment. A server-only route must render it here. */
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

    // For a server-only route, include the rendered fallback in the navigation response. A client-capable route
    // can still render its own Pending view after the stream closes.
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

  /**
   * A document slot waits for SSR to request it. Navigation renders the view directly and lets it suspend where
   * it appears.
   */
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
