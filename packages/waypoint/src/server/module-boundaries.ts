import type { ComponentType, ReactNode } from 'react'

import type { ErrorProps, PendingProps } from '../modules/module-types'
import type { DocumentStore } from './module-binding'
import type { RoutePresentation } from './module-runtime'

import { createElement, Suspense } from 'react'
import { Provider } from 'react-redux'

type RouteViewProps = {
  route: RoutePresentation
  params: PendingProps['params']
  children: ReactNode
  waitForChange: () => Promise<void>
}

function failureView(ErrorView: ComponentType<ErrorProps> | undefined, params: PendingProps['params']) {
  return ErrorView
    ? createElement(ErrorView, { params, error: { message: 'Unable to load this route.' } })
    : createElement('h1', null, 'Internal Server Error')
}

function ModuleView({ route, params, children, store, waitForChange }: RouteViewProps & { store: DocumentStore }) {
  const result = route.present()
  if (result.status === 'failed') return failureView(route.owner.component, params)
  if (result.status === 'pending') throw waitForChange()

  const component = route.module.default
  if (!route.module.select) return createElement(component, { ...result.fields, params, children })

  // React can retry the default component with the same props after a native use()
  // suspends. Give its selector hooks the Redux snapshot that produced those props.
  // A matched child starts its own presentation against the live request store.
  const childRoute = children === null ? null : createElement(Provider, { store, children })
  const view = createElement(component, { ...result.fields, params, children: childRoute })

  return createElement(Provider, { store, serverState: result.state, children: view })
}

function ErrorRegion({ route, params, children, waitForChange }: RouteViewProps) {
  const { status } = route.owner.readiness()
  if (status === 'failed') return failureView(route.owner.component, params)
  if (status === 'pending') throw waitForChange()

  return children
}

/** Give each managed presentation the nearest Error owner and the module's optional native Suspense fallback. */
export function renderRouteModules(
  routes: readonly RoutePresentation[],
  params: PendingProps['params'],
  store: DocumentStore,
  waitForChange: () => Promise<void>,
): ReactNode {
  return routes.reduceRight<ReactNode>((children, route) => {
    let view: ReactNode = createElement(ModuleView, { route, params, children, store, waitForChange })

    if (route.module.Error) view = createElement(ErrorRegion, { route, params, children: view, waitForChange })

    if (!route.module.Pending) return view

    return createElement(Suspense, { fallback: createElement(route.module.Pending, { params }) }, view)
  }, null)
}
