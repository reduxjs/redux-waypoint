import type { Store } from '@reduxjs/toolkit'
import type { ComponentType, ReactNode } from 'react'

import type { ErrorProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '../module-types'
import type { RouteNode } from '../route-tree'

import { createElement, Suspense } from 'react'
import { Provider } from 'react-redux'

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
/** A projection has no value while pending, and a null value on failure. */
type Fields = { value?: ModuleData | null }
type CurrentFields = () => ModuleData | null | undefined
type PresentedFields = { value: ModuleData | null; serverState: unknown }
type ErrorOwner = { presentation?: ComponentType<ErrorProps>; members: CurrentFields[] }

/**
 * A wakeup asks React to check current fields again. It carries no data from the state
 * that originally suspended the render. Suspended views share it until something changes.
 */
function renderWakeup(store: Store<unknown> | undefined, signal: AbortSignal) {
  let pending: Promise<void> | undefined
  let notify: (() => void) | undefined

  function suspend(): never {
    signal.throwIfAborted()

    pending ??= new Promise<void>((resolve) => {
      const state = store?.getState()
      const unsubscribe = store?.subscribe(() => {
        if (!Object.is(state, store.getState())) wake()
      })

      notify = () => {
        unsubscribe?.()
        signal.removeEventListener('abort', wake)
        pending = undefined
        notify = undefined
        resolve()
      }

      signal.addEventListener('abort', wake, { once: true })
    })

    throw pending
  }

  function wake() {
    notify?.()
  }

  return { suspend, wake }
}

function failureView(ErrorView: ErrorOwner['presentation'], params: PendingProps['params']) {
  return ErrorView
    ? createElement(ErrorView, { params, error: { message: 'Unable to load this route.' } })
    : createElement('h1', null, 'Internal Server Error')
}

function ModuleView({
  component,
  present,
  params,
  children,
  selectionStore,
  suspend,
  region,
}: {
  component: ComponentType<RenderProps>
  present: () => PresentedFields | undefined
  params: PendingProps['params']
  children: ReactNode
  selectionStore: Store<unknown> | undefined
  suspend: () => never
  region: ErrorOwner
}) {
  const fields = present()
  if (fields?.value === null) return failureView(region.presentation, params)

  if (fields === undefined) {
    // A failing child may be hidden behind this suspended module after the shell has streamed.
    if (region.members.some((current) => current() === null)) return failureView(region.presentation, params)
    return suspend()
  }

  if (!selectionStore) return createElement(component, { ...fields.value, params, children })

  // React can retry the default component with the same props after a native use()
  // suspends. Give its selector hooks the Redux snapshot that produced those props.
  // A matched child starts its own presentation against the live request store.
  const childRoute = children === null ? null : createElement(Provider, { store: selectionStore, children })
  const view = createElement(component, { ...fields.value, params, children: childRoute })

  return createElement(Provider, { store: selectionStore, serverState: fields.serverState, children: view })
}

function ErrorRegion({
  region,
  params,
  children,
  suspend,
}: {
  region: ErrorOwner
  params: PendingProps['params']
  children: ReactNode
  suspend: () => never
}) {
  // Recheck the whole owner group before revealing its layout. A failure takes priority
  // over a pending sibling. Deeper Error owners make their own reveal decisions.
  const values = region.members.map((current) => current())

  if (values.includes(null)) return failureView(region.presentation, params)
  if (values.includes(undefined)) return suspend()

  return children
}

/**
 * Reuse a selection while its Redux snapshot is current. Pending work already follows
 * Redux updates. Record the state used by each evaluation, including its final retry.
 */
function observeModule<AppStore extends Store<unknown>>(
  project: ReturnType<typeof prepareModuleData<AppStore>>,
  select: BoundaryModule<AppStore>['select'],
  store: AppStore,
  wake: () => void,
  onError: (error: unknown) => void,
): CurrentFields {
  let latest: Fields | undefined
  let selectedState: unknown

  const pick: typeof select =
    select &&
    ((state, context) => {
      selectedState = state
      return select(state, context)
    })

  return () => {
    const state = store.getState()
    if (latest && (!pick || latest.value === undefined || Object.is(selectedState, state))) return latest.value

    selectedState = state
    const fields: Fields = {}
    latest = fields

    const work = project(pick)

    if (work instanceof Promise) {
      void work.then(
        (data) => {
          fields.value = data
          wake()
        },
        (error: unknown) => {
          fields.value = null
          onError(error)
          wake()
        },
      )
    } else {
      fields.value = work
    }
    return fields.value
  }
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

  const { wake, suspend } = renderWakeup(prepared.some(({ module }) => module.select) ? args.store : undefined, signal)
  let failRoot!: (value: null) => void
  const rootFailure = new Promise<null>((resolve) => {
    failRoot = resolve
  })
  const root: ErrorOwner = { members: [] }

  const loads = new Map(
    prepared.map(({ file, module, project }) => {
      const current = observeModule(project, module.select, args.store, wake, (error) => {
        if (signal.aborted) return
        console.error(`Module "${file}" failed.`, error)
        if (root.members.some((fields) => fields() === null)) failRoot(null)
      })
      current()
      return [file, current] as const
    }),
  )

  let region = root
  const nodes = chain.map(({ file }) => {
    const module = bindings.get(file)!
    const current = loads.get(file)!

    if (module.Error) region = { members: [], presentation: module.Error }

    // A reused file can appear at different positions. Pin each node's fields only
    // when its view takes them, independently of the other occurrences.
    let presented: PresentedFields | undefined
    const fields = () => (presented ? presented.value : current())
    const present = () => {
      if (presented) return presented
      const value = current()
      if (value === undefined) return

      presented = { value, serverState: args.store.getState() }
      return presented
    }

    region.members.push(fields)

    return { module, present, region }
  })

  const { params } = args
  const content = nodes.reduceRight<ReactNode>((children, { module, present, region }) => {
    let view: ReactNode = createElement(ModuleView, {
      component: module.default,
      present,
      params,
      children,
      selectionStore: module.select ? args.store : undefined,
      suspend,
      region,
    })

    if (module.Error) {
      view = createElement(ErrorRegion, { region, params, children: view, suspend })
    }

    if (!module.Pending) return view

    return createElement(Suspense, { fallback: createElement(module.Pending, { params }) }, view)
  }, null)

  return { content, rootFailure }
}
