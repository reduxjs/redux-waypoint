import type { MatchedDocument } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ClientViews, DocumentState } from '../shared/flight-model'
import type { RouteActions } from '../shared/route-actions'
import type { StateUpdates } from '../shared/state-updates'
import type { DocumentSlots } from './document-slots'

import { RouteAncestry, RouteLocationProvider } from '@reduxjs/waypoint/internal/navigation'
import { originalFields } from '@reduxjs/waypoint/internal/server'
import { createElement, Suspense } from 'react'

import { createFlightRecordEncoder, encodeRouteInputs, publicModuleError } from '../shared/flight-model'
import { BoundaryView, PendingSlot, Presented, RouteSlot, ModuleView } from '../shared/presentation'
import { NavigationFailure } from '../shared/selection-boundary'

type MatchedRoute = MatchedDocument['routes'][number]

type RouteRendering = { views: ClientViews; updates: StateUpdates } & (
  | { mode: 'document'; slots: DocumentSlots }
  | { mode: 'navigation' }
)

/**
 * The browser calls a route's actions at the page URL using the declaring route's action owner ID. A
 * Form needs the names of the fields each action preserves. A page that answers an invalid form submission gives the
 * submission to the route whose action it submitted. The server has already left out its other fields.
 */
function routeActions(
  { actionOwnerId, module, location }: MatchedRoute,
  submission: MatchedDocument['submission'],
): RouteActions | undefined {
  if (!actionOwnerId || !module.actions) return undefined

  const preserve = Object.fromEntries(
    [...module.actions].flatMap(([name, action]) => (action.preserve?.length ? [[name, action.preserve]] : [])),
  )
  const actions: RouteActions = {
    owner: actionOwnerId,
    names: [...module.actions.keys()],
    url: location.pathname + location.search,
    ...(Object.keys(preserve).length && { preserve }),
  }
  if (submission?.owner !== actionOwnerId) return actions

  const { name, issues, values } = submission
  return { ...actions, submission: { name, issues, values } }
}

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
  { routes, store, waitForChange, submission, rendering }: MatchedDocument,
  context: RouteRendering,
) {
  const { views, updates } = context
  const encodeRecord = createFlightRecordEncoder()

  // A route with an ErrorBoundary waits for the routes React reveals with it in a stream, or for the whole region
  // in a complete document. Navigation checks each module as React reaches it.
  const presentationScope = context.mode === 'navigation' ? 'module' : rendering === 'complete' ? 'region' : 'boundary'

  /** Use the server's Redux snapshot for hydration. After navigation, the view uses the live browser store. */
  function documentSnapshot(selected?: DocumentState) {
    return context.mode === 'document' ? (selected ?? store.getState()) : undefined
  }

  /**
   * Use the nearest route ErrorBoundary, or a generic 500 heading if the route has no error boundary. The view can show
   * in a descendant's place, so it gets the location of the route that declared it for its relative links, and reads
   * only the routes above that route.
   */
  function renderFailure(id: number, route: MatchedRoute, retryable: boolean, through: number) {
    const { boundary } = route.errorRegion
    const snapshot = documentSnapshot()

    if (!boundary) {
      return (
        <Presented id={id} slot="view" snapshot={snapshot} through={through} failed>
          <h1>Internal Server Error</h1>
        </Presented>
      )
    }

    const view = views.has(boundary.file) ? (
      <BoundaryView
        id={id}
        component={boundary.component}
        snapshot={snapshot}
        through={through}
        inputs={encodeRouteInputs(boundary.inputs, encodeRecord)}
        retryable={retryable}
        failed
      />
    ) : (
      <Presented id={id} slot="view" snapshot={snapshot} through={through} failed>
        {createElement(boundary.component, { ...boundary.inputs, error: publicModuleError() })}
      </Presented>
    )

    return (
      <RouteLocationProvider location={boundary.location}>
        <RouteAncestry depth={boundary.depth}>{view}</RouteAncestry>
      </RouteLocationProvider>
    )
  }

  function renderModule(id: number, route: MatchedRoute, children: ReactNode) {
    const outcome = route.present(presentationScope)
    if (outcome.status === 'pending') throw waitForChange()

    // Send the state this outcome read ahead of the view, so the browser store has it before the view renders.
    const through = updates.mark()

    if (outcome.status === 'failed') {
      const fallback = renderFailure(id, route, outcome.producer !== undefined, through)

      // On navigation, report an inherited error when the layout actually renders this child. An omitted child
      // shouldn't replace the layout. A document has already sent the declaring route's view, so the error shows here.
      if (context.mode === 'navigation' && !route.module.ErrorBoundary) return <NavigationFailure fallback={fallback} />

      return fallback
    }

    const clientView = views.get(route.file)
    const { kind, pattern } = route.node

    if (!clientView) {
      return (
        <Presented
          id={id}
          slot="view"
          snapshot={documentSnapshot()}
          through={through}
          ownsErrors={!!route.module.ErrorBoundary}
          route={{ kind, pattern, file: route.file }}
        >
          {createElement(route.module.default, { ...outcome.fields, ...route.inputs, children })}
        </Presented>
      )
    }

    // Use the snapshot the selector read so selected props and Redux hooks agree during hydration.
    const snapshot = documentSnapshot(route.module.select ? outcome.state : undefined)

    return (
      <ModuleView
        id={id}
        component={route.module.default}
        select={clientView.select}
        route={{ kind, pattern }}
        file={route.file}
        ErrorBoundary={route.module.ErrorBoundary}
        data={encodeRecord(outcome.fields.data)}
        loaderData={encodeRecord(outcome.fields.loaderData, () => originalFields(outcome.record))}
        inputs={encodeRouteInputs(route.inputs, encodeRecord)}
        actions={routeActions(route, submission)}
        snapshot={snapshot}
        through={through}
      >
        {children}
      </ModuleView>
    )
  }

  function withPending(id: number, route: MatchedRoute, content: ReactNode) {
    const Pending = route.module.Pending
    if (!Pending) return content

    const hasClientView = views.has(route.file)

    const renderPending = () => {
      const through = updates.mark()

      if (hasClientView) {
        return (
          <BoundaryView
            id={id}
            component={Pending}
            snapshot={store.getState()}
            through={through}
            inputs={encodeRouteInputs(route.inputs, encodeRecord)}
            failed={false}
          />
        )
      }

      return (
        <Presented id={id} slot="pending" snapshot={documentSnapshot()} through={through}>
          {createElement(Pending, route.inputs)}
        </Presented>
      )
    }

    // For a server-only route, include the rendered fallback in the navigation response. A client-capable route
    // can still render its own Pending view after the stream closes.
    const fallback =
      context.mode === 'navigation' && !hasClientView ? (
        <NavigationView render={renderPending} />
      ) : (
        <PendingSlot
          initial={
            context.mode === 'document' ? (
              <RouteSlot {...context.slots.register(id, 'pending', renderPending)} />
            ) : undefined
          }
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
    if (context.mode === 'document') return <RouteSlot {...context.slots.register(id, 'view', renderView)} />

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
