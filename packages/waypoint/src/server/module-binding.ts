import type { ComponentType } from 'react'

import type {
  ErrorBoundaryProps,
  InputSchemas,
  LoaderArgs,
  PendingProps,
  RequestMiddleware,
  RouteProps,
} from '../modules/module-types'
import type { ModuleSelector } from '../modules/selection-observer'
import type { RouteNode } from '../routing/route-tree'
import type { DocumentState, DocumentStore } from '../store'
import type { BoundAction } from './actions'

import { isStandardSchema } from '../modules/standard-schema'
import { readActions } from './actions'
import { readMiddleware } from './middleware'

export type { DocumentState, DocumentStore } from '../store'

/** An absent or undefined route schema leaves that URL input raw. */
type OptionalInputSchemas = { [Name in keyof InputSchemas]?: InputSchemas[Name] | undefined }

export type ModuleTable = Readonly<
  Record<string, OptionalInputSchemas & { default: unknown; middleware?: unknown; actions?: unknown }>
>

/** After filename lookup, the runtime knows the loader's field names only when its record settles. */
type BoundRouteProps = RouteProps<InputSchemas & { loader: () => Record<string, unknown> }>

export type BoundModule = OptionalInputSchemas & {
  middleware?: readonly RequestMiddleware<InputSchemas>[]
  actions?: ReadonlyMap<string, BoundAction>
  loader?: (args: LoaderArgs<InputSchemas, DocumentStore>) => unknown
  select?: ModuleSelector<DocumentState>
  default: ComponentType<BoundRouteProps>
  Pending?: ComponentType<PendingProps<InputSchemas>>
  ErrorBoundary?: ComponentType<ErrorBoundaryProps<InputSchemas>>
}

/** Look up each route's module once and check that it exports a default component, valid schemas, middleware and actions. */
export function bindModules(routes: readonly RouteNode[], modules: ModuleTable): ReadonlyMap<string, BoundModule> {
  const bindings = new Map<string, BoundModule>()

  for (const { file } of routes) {
    if (bindings.has(file)) continue

    const module = Object.hasOwn(modules, file) ? modules[file] : undefined
    if (!module?.default) throw new Error(`Missing default component for route module "${file}".`)

    // Only a managed component has caller props for a `props` schema to check.
    if (Object.hasOwn(module, 'props')) {
      throw new Error(`Route module "${file}" cannot export props; only managed components receive caller props.`)
    }

    const moduleLabel = `Route module "${file}"`
    for (const name of ['params', 'search'] as const) {
      const schema = module[name]
      if (schema !== undefined && !isStandardSchema(schema)) {
        throw new TypeError(
          `${moduleLabel} must export ${name} as a Standard Schema V1 validator or omit it for raw inputs.`,
        )
      }
    }

    // A declared export that evaluates to undefined, like a forward of a missing binding, fails instead of running no
    // middleware. Requests run the checked copies.
    const hasMiddleware = Object.hasOwn(module, 'middleware')
    const hasActions = Object.hasOwn(module, 'actions')
    const bound =
      hasMiddleware || hasActions
        ? {
            ...module,
            ...(hasMiddleware && { middleware: readMiddleware(module.middleware, moduleLabel) }),
            ...(hasActions && { actions: readActions(module.actions, moduleLabel) }),
          }
        : module

    // The generated table contains modules with different props. Keep each component
    // paired with its own loader and selector when erasing the file-specific types.
    bindings.set(file, bound as BoundModule)
  }

  return bindings
}
