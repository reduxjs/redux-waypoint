import type { ComponentType, ReactNode } from 'react'

import type { ErrorProps, LoaderArgs, PendingProps, RouteProps } from '../module-types'
import type { RouteNode } from '../route-tree'

import { createElement, Suspense, use } from 'react'

import { loadModuleData } from './load-module'

type RenderProps = RouteProps<{ loader: () => Record<string, unknown> }>

/** Infer component props from the file's loader result before storing it in the filename lookup. */
export type BoundaryModule<AppStore, Result = unknown> = {
  default: ComponentType<unknown extends Result ? RenderProps : RouteProps<{ loader: () => Result }>>
  loader?: (args: LoaderArgs<unknown, AppStore>) => Result
  Pending?: ComponentType<PendingProps>
  Error?: ComponentType<ErrorProps>
}

type ModuleData = Awaited<ReturnType<typeof loadModuleData>>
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
export function createModulePresentation<AppStore>(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundaryModule<AppStore>>,
  args: LoaderArgs<unknown, AppStore>,
) {
  const loads = new Map<string, ModuleData | Promise<ModuleData>>()
  const unowned: Promise<ModuleData>[] = []
  let owner = unowned

  const nodes = chain.map(({ file }) => {
    const module = bindings.get(file)!
    let work = loads.get(file)
    if (!work) {
      work = loadModuleData(file, module.loader, args)
      if (work instanceof Promise) {
        void work.catch((error: unknown) => {
          if (!args.request.signal.aborted) console.error(`Loader for "${file}" failed.`, error)
        })
      }
      loads.set(file, work)
    }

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
