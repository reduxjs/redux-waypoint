import type { Store } from '@reduxjs/toolkit'
import type { ComponentType, ReactNode } from 'react'

import type { ErrorProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '../module-types'
import type { RouteNode } from '../route-tree'

import { createElement, Suspense, use } from 'react'

import { createPromiseReader, prepareModuleData } from './load-module'

type RawModule = { loader: () => Record<string, unknown> }
type RenderProps = RouteProps<RawModule>
type LocalLoader<Result> = unknown extends Result ? RawModule : { loader: () => Result }
type SelectionOf<Selector> = Selector extends (...args: never[]) => unknown ? { select: Selector } : {}

/** Infer component props from the projection its module uses. Raw fields always come from its loader. */
export type BoundaryModule<AppStore extends Store<unknown>, Result = unknown, Selector = unknown> = {
  loader?: (args: LoaderArgs<unknown, AppStore>) => Result
  select?: (state: ReturnType<AppStore['getState']>, context: SelectArgs<LocalLoader<Result>>) => unknown
  default: ComponentType<RouteProps<LocalLoader<Result> & SelectionOf<Selector>>>
  Pending?: ComponentType<PendingProps>
  Error?: ComponentType<ErrorProps>
}

type ModuleData = Awaited<ReturnType<ReturnType<typeof prepareModuleData>>>
type Readiness<Value> = { value: Value } | { promise: Promise<Value>; value?: Value }

/** Save the settled value so ready work can render immediately. React only sees a stable promise and a safe outcome. */
function observe<Value>(work: Value | Promise<Value>, failure: Value): Readiness<Value> {
  if (!(work instanceof Promise)) return { value: work }

  const ready: Readiness<Value> = {
    promise: work.then(
      (value) => (ready.value = value),
      () => (ready.value = failure),
    ),
  }
  return ready
}

function useReady<Value>(ready: Readiness<Value>): Value {
  return 'value' in ready ? ready.value : use(ready.promise)
}

function ModuleView({
  component,
  fields,
  params,
  children,
}: {
  component: ComponentType<RenderProps>
  fields: Readiness<ModuleData | null>
  params: PendingProps['params']
  children: ReactNode
}) {
  const data = useReady(fields)

  if (!data) return createElement('h1', null, 'Internal Server Error')

  return createElement(component, { ...data, params, children })
}

function ErrorRegion({
  ready,
  presentation,
  params,
  children,
}: {
  ready: Readiness<boolean>
  presentation: ComponentType<ErrorProps>
  params: PendingProps['params']
  children: ReactNode
}) {
  return useReady(ready)
    ? children
    : createElement(presentation, { params, error: { message: 'Unable to load this route.' } })
}

/** Start each matched file once and compose node-local presentation inside its nearest enclosing boundaries. */
export function createModulePresentation<AppStore extends Store<unknown>>(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundaryModule<AppStore>>,
  args: LoaderArgs<unknown, AppStore>,
  signal: AbortSignal,
) {
  const reader = createPromiseReader()
  // Start every loader first: a synchronous dispatch by a later route is visible to the
  // first selector, and no selector can introduce a waterfall between loaders.
  const files = new Set(chain.map(({ file }) => file))
  const prepared = Array.from(files, (file) => {
    const module = bindings.get(file)!
    return { file, module, project: prepareModuleData(file, module.loader, args, reader, signal) }
  })

  const loads = new Map(
    prepared.map(({ file, module, project }) => {
      const work = project(module.select)
      if (work instanceof Promise) {
        void work.catch((error: unknown) => {
          if (!signal.aborted) console.error(`Module "${file}" failed.`, error)
        })
      }
      return [file, work] as const
    }),
  )

  const unowned: Promise<ModuleData>[] = []
  let owner = unowned

  const nodes = chain.map(({ file }) => {
    const module = bindings.get(file)!
    const work = loads.get(file)!
    const owned: Promise<ModuleData>[] | undefined = module.Error ? [] : undefined
    if (owned) owner = owned
    if (work instanceof Promise) owner.push(work)

    return { module, work, owned, hasErrorOwner: owner !== unowned }
  })

  // After the shell commits, an unowned failure must also wake any pending enclosing
  // module. Otherwise its Pending could hide the failing child indefinitely.
  const rootFailure = new Promise<null>((resolve) => {
    for (const work of unowned) void work.catch(() => resolve(null))
  })

  const { params } = args
  const content = nodes.reduceRight<ReactNode>((children, { module, work, owned, hasErrorOwner }) => {
    const fields = observe(!hasErrorOwner && work instanceof Promise ? Promise.race([work, rootFailure]) : work, null)

    // A server stream cannot retract a revealed layout. Wait for all failures that
    // this Error owns to be ruled out before revealing its default view. A nested
    // Error owns a separate group, so its work does not delay this boundary.
    let view: ReactNode = createElement(ModuleView, { component: module.default, fields, params, children })
    if (module.Error && owned?.length) {
      const ready = observe(
        Promise.all(owned).then(() => true),
        false,
      )
      view = createElement(ErrorRegion, { ready, presentation: module.Error, params, children: view })
    }

    if (!module.Pending) return view
    return createElement(Suspense, { fallback: createElement(module.Pending, { params }) }, view)
  }, null)

  return { content, rootFailure }
}
