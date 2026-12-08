import type { Store } from '@reduxjs/toolkit'
import type { ComponentType } from 'react'

import type {
  ErrorProps,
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

import { readActions } from './actions'
import { readMiddleware } from './middleware'

export type { DocumentState, DocumentStore } from '../store'

/** The shared runtime knows the loader returns a record even when it doesn't know the individual field types. */
type RawLoader = { loader: () => Record<string, unknown> }
type LocalLoader<Result> = unknown extends Result ? RawLoader : { loader: () => Result }
type LocalSelector<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/** Check each component using the loader, selector, and input schemas from its own file. */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector, Schemas = unknown> = Partial<InputSchemas> & {
  /** The response waits for this route's loader to return its top-level result. */
  loaderResponse?: 'blocking'
  middleware?: readonly RequestMiddleware<Schemas>[]
  actions?: unknown
  loader?: (args: LoaderArgs<Schemas, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<Schemas & LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<Schemas & LocalLoader<Result> & LocalSelector<Selector>>>
  Pending?: ComponentType<PendingProps<Schemas>>
  Error?: ComponentType<ErrorProps<Schemas>>
}

/** Use this file's named schema if it implements Standard Schema. */
type SchemaExport<Name extends keyof InputSchemas, SchemasByFile, File> = File extends keyof SchemasByFile
  ? SchemasByFile[File] extends InputSchemas[Name]
    ? Record<Name, SchemasByFile[File]>
    : {}
  : {}

/** A file that exports `loaderResponse` can answer with `response()` or a native Response. */
type DeclarationExport<Declarations, File> = File extends keyof Declarations
  ? Declarations[File] extends 'blocking'
    ? { loaderResponse: 'blocking' }
    : {}
  : {}

/** Infer each kind of export separately, then let `DocumentModules` match them up by filename. */
type SelectorExports<Selectors> = { readonly [File in keyof Selectors]: { select?: Selectors[File] } }
type DeclarationExports<Declarations> = {
  readonly [File in keyof Declarations]: { loaderResponse?: Declarations[File] }
}
type ParamsExports<Params> = { readonly [File in keyof Params]: { params?: Params[File] } }
type SearchExports<Search> = { readonly [File in keyof Search]: { search?: Search[File] } }

/** Infer each file's exports independently, so a component is checked against its own loader and schemas. */
export type DocumentModules<Results, Selectors, AppStore extends Store<unknown>, Params, Search, Declarations = {}> = {
  readonly [File in keyof Results]: ModuleExports<
    AppStore,
    Results[File],
    File extends keyof Selectors ? Selectors[File] : unknown,
    SchemaExport<'params', Params, File> & SchemaExport<'search', Search, File> & DeclarationExport<Declarations, File>
  >
} & SelectorExports<Selectors> &
  ParamsExports<Params> &
  SearchExports<Search> &
  DeclarationExports<Declarations>

export type ModuleTable = Readonly<
  Record<
    string,
    Partial<InputSchemas> & { default: unknown; middleware?: unknown; actions?: unknown; loaderResponse?: unknown }
  >
>

/** After filename lookup, only the common shape of a module's exports is known. Actions are looked up by name. */
export type BoundModule = Omit<ModuleExports<DocumentStore, unknown, unknown, InputSchemas>, 'actions'> & {
  actions?: ReadonlyMap<string, BoundAction>
}

/**
 * Look up each route's module once and check that it exports a default component, valid middleware and actions, and
 * no `loaderResponse` other than `'blocking'`.
 */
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

    if (Object.hasOwn(module, 'loaderResponse') && module.loaderResponse !== 'blocking') {
      throw new Error(`Route module "${file}" must export loaderResponse as 'blocking'.`)
    }

    // A declared export that evaluates to undefined, like a forward of a missing binding, fails instead of running no
    // middleware. Requests run the checked copies.
    const owner = `Route module "${file}"`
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
