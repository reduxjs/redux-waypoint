import type { Store } from '@reduxjs/toolkit'
import type { ComponentType } from 'react'

import type {
  ErrorBoundaryProps,
  InputSchemas,
  LoaderArgs,
  PendingProps,
  RequestMiddleware,
  RouteProps,
  SelectArgs,
} from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { DocumentStore } from '../store'
import type { BoundAction } from './actions'

import { isStandardSchema } from '../modules/standard-schema'
import { readActions } from './actions'
import { readMiddleware } from './middleware'

export type { DocumentState, DocumentStore } from '../store'

/** The shared runtime knows the loader returns a record even when it doesn't know the individual field types. */
type RawLoader = { loader: () => Record<string, unknown> }
type LocalLoader<Result> = unknown extends Result ? RawLoader : { loader: () => Result }
type LocalSelector<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/** An absent or undefined route schema leaves that URL input raw. */
type OptionalInputSchemas = { [Name in keyof InputSchemas]?: InputSchemas[Name] | undefined }

/** Check each component using the loader, selector, and input schemas from its own file. */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector, Schemas = unknown> = OptionalInputSchemas & {
  middleware?: readonly RequestMiddleware<Schemas>[]
  actions?: unknown
  loader?: (args: LoaderArgs<Schemas, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<Schemas & LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<Schemas & LocalLoader<Result> & LocalSelector<Selector>>>
  Pending?: ComponentType<PendingProps<Schemas>>
  ErrorBoundary?: ComponentType<ErrorBoundaryProps<Schemas>>
}

/** Use this file's named schema if it implements Standard Schema. */
type SchemaExport<Name extends keyof InputSchemas, SchemasByFile, File> = File extends keyof SchemasByFile
  ? SchemasByFile[File] extends InputSchemas[Name]
    ? Record<Name, SchemasByFile[File]>
    : {}
  : {}

/** Infer each kind of export separately, then let `DocumentModules` match them up by filename. */
type SelectorExports<Selectors> = { readonly [File in keyof Selectors]: { select?: Selectors[File] } }
type ParamsExports<Params> = { readonly [File in keyof Params]: { params?: Params[File] } }
type SearchExports<Search> = { readonly [File in keyof Search]: { search?: Search[File] } }

/** Infer each file's exports independently, so a component is checked against its own loader and schemas. */
export type DocumentModules<Results, Selectors, AppStore extends Store<unknown>, Params, Search> = {
  readonly [File in keyof Results]: ModuleExports<
    AppStore,
    Results[File],
    File extends keyof Selectors ? Selectors[File] : unknown,
    SchemaExport<'params', Params, File> & SchemaExport<'search', Search, File>
  >
} & SelectorExports<Selectors> &
  ParamsExports<Params> &
  SearchExports<Search>

export type ModuleTable = Readonly<
  Record<string, OptionalInputSchemas & { default: unknown; middleware?: unknown; actions?: unknown }>
>

/** After filename lookup, only the common shape of a module's exports is known. Actions are looked up by name. */
export type BoundModule = Omit<ModuleExports<DocumentStore, unknown, unknown, InputSchemas>, 'actions'> & {
  actions?: ReadonlyMap<string, BoundAction>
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

    const owner = `Route module "${file}"`
    for (const name of ['params', 'search'] as const) {
      const schema = module[name]
      if (schema !== undefined && !isStandardSchema(schema)) {
        throw new TypeError(`${owner} must export ${name} as a Standard Schema V1 validator or omit it for raw inputs.`)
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
            ...(hasMiddleware && { middleware: readMiddleware(module.middleware, owner) }),
            ...(hasActions && { actions: readActions(module.actions, owner) }),
          }
        : module

    // The generated table contains modules with different props. Keep each component
    // paired with its own loader and selector when erasing the file-specific types.
    bindings.set(file, bound as BoundModule)
  }

  return bindings
}
