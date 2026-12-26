import type { ComponentType } from 'react'

import type {
  ErrorBoundaryProps,
  LoaderArgs,
  PendingProps,
  RequestMiddleware,
  RouteProps,
} from '../modules/module-types'
import type { ModuleSelector } from '../modules/selection-observer'
import type { RouteNode } from '../routing/route-tree'
import type { DocumentState, DocumentStore } from '../store'
import type { BoundAction } from './actions'

import { readActions } from './actions'
import { readMiddleware } from './middleware'

export type { DocumentState, DocumentStore } from '../store'

export type ModuleTable = Readonly<Record<string, { default: unknown; middleware?: unknown; actions?: unknown }>>

/** After filename lookup, the runtime knows the loader's field names only when its record settles. */
type BoundRouteProps = RouteProps<{ loader: () => Record<string, unknown> }>

export type BoundModule = {
  middleware?: readonly RequestMiddleware<unknown>[]
  actions?: ReadonlyMap<string, BoundAction>
  loader?: (args: LoaderArgs<DocumentStore>) => unknown
  select?: ModuleSelector<DocumentState>
  default: ComponentType<BoundRouteProps>
  Pending?: ComponentType<PendingProps>
  ErrorBoundary?: ComponentType<ErrorBoundaryProps>
}

/** Look up each route's module once and check that it exports a default component, middleware and actions. */
export function bindModules(
  routes: readonly RouteNode[],
  modules: ModuleTable,
  apiMiddleware?: ReadonlyMap<string, readonly RequestMiddleware<unknown>[]>,
): ReadonlyMap<string, BoundModule> {
  const bindings = new Map<string, BoundModule>()

  for (const { file } of routes) {
    if (bindings.has(file)) continue

    const module = Object.hasOwn(modules, file) ? modules[file] : undefined
    if (!module?.default) throw new Error(`Missing default component for route module "${file}".`)

    const moduleLabel = `Route module "${file}"`

    // A declared export that evaluates to undefined, like a forward of a missing binding, fails instead of running no
    // middleware. Requests run the checked copies.
    // API ancestors already have a checked copy. Use it even if the original array changed before the first page.
    const shared = apiMiddleware?.get(file)
    const hasMiddleware = shared !== undefined || Object.hasOwn(module, 'middleware')
    const hasActions = Object.hasOwn(module, 'actions')
    const bound =
      hasMiddleware || hasActions
        ? {
            ...module,
            ...(hasMiddleware && { middleware: shared ?? readMiddleware(module.middleware, moduleLabel) }),
            ...(hasActions && { actions: readActions(module.actions, moduleLabel) }),
          }
        : module

    // The generated table contains modules with different props. Keep each component
    // paired with its own loader and selector when erasing the file-specific types.
    bindings.set(file, bound as BoundModule)
  }

  return bindings
}
