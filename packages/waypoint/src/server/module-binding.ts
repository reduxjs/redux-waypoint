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

type RawLoader = { loader: () => Record<string, unknown> }
type LocalLoader<Result> = unknown extends Result ? RawLoader : { loader: () => Result }
type LocalSelector<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/** Check the component against the loader and selector exported by this particular file. */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector, Module = unknown> = Partial<InputSchemas> & {
  loader?: (args: LoaderArgs<Module, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<Module & LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<Module & LocalLoader<Result> & LocalSelector<Selector>>>
  Pending?: ComponentType<PendingProps<Module>>
  Error?: ComponentType<ErrorProps<Module>>
}

type SchemaExport<Name extends keyof InputSchemas, Schemas, File> = File extends keyof Schemas
  ? Schemas[File] extends InputSchemas[Name]
    ? Record<Name, Schemas[File]>
    : {}
  : {}

/** Infer each file's exports independently, so a component is checked against its own loader and schemas. */
export type DocumentModules<Results, Selectors, AppStore extends Store<unknown>, Params, Search> = {
  readonly [File in keyof Results]: ModuleExports<
    AppStore,
    Results[File],
    File extends keyof Selectors ? Selectors[File] : unknown,
    SchemaExport<'params', Params, File> & SchemaExport<'search', Search, File>
  >
} & { readonly [File in keyof Selectors]: { select?: Selectors[File] } } & {
  readonly [File in keyof Params]: { params?: Params[File] }
} & { readonly [File in keyof Search]: { search?: Search[File] } }

export type ModuleTable = Readonly<Record<string, Partial<InputSchemas> & { default: unknown }>>

/** After filename lookup, only the common shape of a module's exports is known. */
export type BoundModule = ModuleExports<DocumentStore, unknown, unknown, InputSchemas>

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
