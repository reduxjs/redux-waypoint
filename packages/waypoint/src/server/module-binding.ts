import type { Store } from '@reduxjs/toolkit'
import type { ComponentType } from 'react'

import type {
  ErrorProps,
  InputSchemas,
  LoaderArgs,
  PendingProps,
  RouteProps,
  SelectArgs,
} from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { DocumentStore } from '../store'

export type { DocumentState, DocumentStore } from '../store'

/** A loader whose result type has been erased still returns a plain record. */
type RawLoader = { loader: () => Record<string, unknown> }
type LocalLoader<Result> = unknown extends Result ? RawLoader : { loader: () => Result }
type LocalSelector<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/**
 * Check the component against the loader and selector exported by this particular file.
 * `Schemas` holds the file's own params and search schema exports.
 */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector, Schemas = unknown> = Partial<InputSchemas> & {
  loader?: (args: LoaderArgs<Schemas, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<Schemas & LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<Schemas & LocalLoader<Result> & LocalSelector<Selector>>>
  Pending?: ComponentType<PendingProps<Schemas>>
  Error?: ComponentType<ErrorProps<Schemas>>
}

/** The named schema inferred for one file, when it is a valid Standard Schema. */
type SchemaExport<Name extends keyof InputSchemas, SchemasByFile, File> = File extends keyof SchemasByFile
  ? SchemasByFile[File] extends InputSchemas[Name]
    ? Record<Name, SchemasByFile[File]>
    : {}
  : {}

/** Each map infers a single export of every file, which DocumentModules then checks together. */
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

export type ModuleTable = Readonly<Record<string, Partial<InputSchemas> & { default: unknown }>>

/** After filename lookup, only the common shape of a module's exports is known. */
export type BoundModule = ModuleExports<DocumentStore, unknown, unknown, InputSchemas>

/** Pair every route file with its module exports, which must include a default component. */
export function bindModules(routes: readonly RouteNode[], modules: ModuleTable): ReadonlyMap<string, BoundModule> {
  const bindings = new Map<string, BoundModule>()

  for (const { file } of routes) {
    if (bindings.has(file)) continue

    const module = Object.hasOwn(modules, file) ? modules[file] : undefined
    if (!module?.default) throw new Error(`Missing default component for route module "${file}".`)

    // The generated table contains modules with different props. Keep each component
    // paired with its own loader and selector when erasing the file-specific types.
    bindings.set(file, module as BoundModule)
  }

  return bindings
}
