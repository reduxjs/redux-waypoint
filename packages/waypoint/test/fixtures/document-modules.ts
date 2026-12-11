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
} from '../../src/modules/module-types'
import type { ModuleTable } from '../../src/server/module-binding'

type RawLoader = { loader: () => Record<string, unknown> }
type LocalLoader<Result> = unknown extends Result ? RawLoader : { loader: () => Result }
type LocalSelector<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/** Check each component using the loader, selector, and input schemas from its own file. */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector, Schemas = unknown> = ModuleTable[string] & {
  middleware?: readonly RequestMiddleware<Schemas>[]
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
