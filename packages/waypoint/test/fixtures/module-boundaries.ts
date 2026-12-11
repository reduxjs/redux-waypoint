import type { ReactNode } from 'react'

import type { DocumentStore } from '../../src/server/module-binding'
import type { PresentationScope, RoutePresentation } from '../../src/server/route-presentation'

import { createElement, Suspense } from 'react'
import { Provider } from 'react-redux'

type RouteViewProps = {
  route: RoutePresentation
  children: ReactNode
  waitForChange: () => Promise<void>
  scope: PresentationScope
}

function ModuleView({ route, children, store, waitForChange, scope }: RouteViewProps & { store: DocumentStore }) {
  const result = route.present(scope)
  if (result.status === 'failed') {
    const boundary = route.errorRegion.boundary
    return boundary
      ? createElement(boundary.component, { ...boundary.inputs, error: { message: 'Unable to load this route.' } })
      : createElement('h1', null, 'Internal Server Error')
  }
  if (result.status === 'pending') throw waitForChange()

  const component = route.module.default

  if (!route.module.select) return createElement(component, { ...result.fields, ...route.inputs, children })

  // React can retry the default component with the same props after a native use()
  // suspends. Give its selector hooks the Redux snapshot that produced those props.
  // A matched child starts its own presentation against the live request store.
  const childRoute = children === null ? null : createElement(Provider, { store, children })
  const view = createElement(component, { ...result.fields, ...route.inputs, children: childRoute })

  return createElement(Provider, { store, serverState: result.state, children: view })
}

/** Give each managed presentation its nearest ErrorBoundary and the module's optional native Suspense fallback. */
export function renderRouteModules(
  routes: readonly RoutePresentation[],
  store: DocumentStore,
  waitForChange: () => Promise<void>,
  scope: PresentationScope = 'region',
): ReactNode {
  return routes.reduceRight<ReactNode>((children, route) => {
    const view = createElement(ModuleView, { route, children, store, waitForChange, scope })

    if (!route.module.Pending) return view

    return createElement(Suspense, { fallback: createElement(route.module.Pending, route.inputs) }, view)
  }, null)
}
