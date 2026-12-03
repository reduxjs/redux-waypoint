import type { MatchedDocument } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { DocumentSlots } from './document-slots'
import type { ClientViews, Slot } from './model'

import { RouteLocationProvider } from '@reduxjs/waypoint/internal/navigation'
import { originalFields } from '@reduxjs/waypoint/internal/server'
import { createElement, Suspense } from 'react'

import { createFlightRecordEncoder, publicRouteError } from './model'
import { BoundaryView, PendingSlot, Presented, RouteSlot, RouteView } from './presentation'
import { NavigationFailure } from './selection-boundary'

type MatchedRoute = MatchedDocument['routes'][number]

/** Flight can suspend this server component independently inside a client layout's children.
 * Only React in the browser knows whether that layout will actually render the slot.
 */
function NavigationView({ render }: { render: () => ReactNode }) {
  return render()
}

/** Slot IDs identify positions in this request's chain. React keys identify the manifest node
 * and its path bindings across visits. Both document and navigation views use the same positions.
 */
export function renderRouteChain(
  { routes, store, params, waitForChange }: MatchedDocument,
  views: ClientViews,
  presentation?: DocumentSlots,
) {
  const entries = Object.entries(params)
  const encodeRecord = createFlightRecordEncoder()

  function documentSlot(id: number, slot: Slot, render: () => ReactNode) {
    if (presentation) return <RouteSlot id={id} slot={slot} result={presentation.register(id, slot, render)} />
  }

  function failure(id: number, route: MatchedRoute) {
    const { file, component } = route.owner
    const snapshot = presentation ? store.getState() : undefined

    if (component && file !== undefined && views.has(file))
      return <BoundaryView id={id} component={component} snapshot={snapshot} params={entries} failed />

    const view = component ? (
      createElement(component, { params, error: publicRouteError() })
    ) : (
      <h1>Internal Server Error</h1>
    )

    return (
      <Presented id={id} slot="view" snapshot={snapshot}>
        {view}
      </Presented>
    )
  }

  function renderModule(id: number, route: MatchedRoute, children: ReactNode) {
    const client = views.get(route.file)
    const outcome = route.present(presentation ? 'region' : 'module')

    if (outcome.status === 'pending') throw waitForChange()
    if (outcome.status === 'failed') {
      const fallback = failure(id, route)
      return presentation || route.module.Error ? fallback : <NavigationFailure fallback={fallback} />
    }

    if (!client) {
      return (
        <Presented
          id={id}
          slot="view"
          snapshot={presentation ? store.getState() : undefined}
          ownsErrors={!!route.module.Error}
        >
          {createElement(route.module.default, { ...outcome.fields, params, children })}
        </Presented>
      )
    }

    const snapshot = presentation && (route.module.select ? outcome.state : store.getState())

    return (
      <RouteView
        id={id}
        component={route.module.default}
        select={client.select}
        file={route.file}
        Error={route.module.Error}
        data={encodeRecord(outcome.fields.data, () =>
          Reflect.ownKeys(outcome.fields.data).map((key) => [key, Reflect.get(outcome.fields.data, key)]),
        )}
        loaderData={encodeRecord(outcome.fields.loaderData, () => originalFields(outcome.record))}
        params={entries}
        snapshot={snapshot}
      >
        {children}
      </RouteView>
    )
  }

  function withPending(id: number, route: MatchedRoute, content: ReactNode) {
    const Pending = route.module.Pending
    if (!Pending) return content

    const client = views.has(route.file)
    const renderPending = () =>
      client ? (
        <BoundaryView id={id} component={Pending} snapshot={store.getState()} params={entries} failed={false} />
      ) : (
        <Presented id={id} slot="pending" snapshot={presentation ? store.getState() : undefined}>
          {createElement(Pending, { params })}
        </Presented>
      )

    // A navigation can carry an explicit Server Component's rendered fallback.
    // Client-capable fallbacks can run locally, including after the stream closes.
    const fallback =
      !presentation && !client ? (
        <NavigationView render={renderPending} />
      ) : (
        <PendingSlot
          initial={documentSlot(id, 'pending', renderPending)}
          component={client ? Pending : undefined}
          params={entries}
        />
      )

    return <Suspense fallback={fallback}>{content}</Suspense>
  }

  return routes.reduceRight<ReactNode>((children, route, id) => {
    const renderView = () => renderModule(id, route, children)
    const content = documentSlot(id, 'view', renderView) ?? (
      <RouteSlot id={id} slot="view">
        <NavigationView render={renderView} />
      </RouteSlot>
    )

    return (
      <RouteLocationProvider key={route.key} location={route.location}>
        {withPending(id, route, content)}
      </RouteLocationProvider>
    )
  }, null)
}
