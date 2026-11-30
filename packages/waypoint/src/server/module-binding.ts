import type { Store } from '@reduxjs/toolkit'
import type { ComponentType } from 'react'

import type { ErrorProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'

export type DocumentState = { waypoint: RouteState }

export type DocumentStore = Store<DocumentState>

type RawLoader = { loader: () => Record<string, unknown> }
type LocalLoader<Result> = unknown extends Result ? RawLoader : { loader: () => Result }
type LocalSelector<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/** Check the component against the loader and selector exported by this particular file. */
type ModuleExports<AppStore extends Store<unknown>, Result, Selector> = {
  loader?: (args: LoaderArgs<unknown, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<LocalLoader<Result> & LocalSelector<Selector>>>
  Pending?: ComponentType<PendingProps>
  Error?: ComponentType<ErrorProps>
}

/** Infer each loader result and selector independently when checking the handler's module table. */
export type DocumentModules<Results, Selectors, AppStore extends Store<unknown>> = {
  readonly [File in keyof Results]: ModuleExports<
    AppStore,
    Results[File],
    File extends keyof Selectors ? Selectors[File] : unknown
  >
} & {
  readonly [File in keyof Selectors]: { select?: Selectors[File] }
}

export type ModuleTable = Readonly<Record<string, { default: unknown }>>

/** After filename lookup, only the common shape of a module's exports is known. */
export type BoundModule = ModuleExports<DocumentStore, unknown, unknown>

export function bindModules(routes: readonly RouteNode[], modules: ModuleTable): ReadonlyMap<string, BoundModule> {
  const bindings = new Map<string, BoundModule>()

  for (const { file } of routes) {
    if (bindings.has(file)) continue

    const module = Object.hasOwn(modules, file) ? modules[file] : undefined
    if (!module?.default) throw new Error(`Missing default component for route module "${file}".`)

    // The handler overloads checked each file before this lookup. Keep its exports
    // together so the runtime only hands that file's data back to its component.
    bindings.set(file, module as BoundModule)
  }

  return bindings
}
