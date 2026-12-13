import type { Store } from '@reduxjs/toolkit'
import type { ComponentType } from 'react'

import type {
  ErrorBoundaryProps,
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

/** Check each component using the loader and selector from its own file. */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector> = ModuleTable[string] & {
  middleware?: readonly RequestMiddleware<unknown>[]
  loader?: (args: LoaderArgs<unknown, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<LocalLoader<Result> & LocalSelector<Selector>>>
  Pending?: ComponentType<PendingProps>
  ErrorBoundary?: ComponentType<ErrorBoundaryProps>
}

/** Infer selectors separately from loader results, then pair them by filename. */
type SelectorExports<Selectors> = { readonly [File in keyof Selectors]: { select?: Selectors[File] } }

export type DocumentModules<Results, Selectors, AppStore extends Store<unknown>> = {
  readonly [File in keyof Results]: ModuleExports<
    AppStore,
    Results[File],
    File extends keyof Selectors ? Selectors[File] : unknown
  >
} & SelectorExports<Selectors>
