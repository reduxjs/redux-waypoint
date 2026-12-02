import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs } from '../modules/module-types'
import type { RouteLocation } from '../navigation/destination'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule, DocumentState, DocumentStore } from './module-binding'
import type { FailedSelection, ModuleReadiness, SettledSelection } from './module-selection'

import { createPromiseReader } from '../modules/promise-reader'
import { parsePath } from '../routing/path'
import { startModuleLoader } from './load-module'
import { ModuleSelection } from './module-selection'

/**
 * All suspended views can wait on the same change. A wakeup only signals that a
 * view should check its current selection again. It never carries obsolete data.
 */
function presentationChanges(store: Store<unknown> | undefined, signal: AbortSignal) {
  let pending: Promise<void> | undefined
  let notify: (() => void) | undefined

  function wake() {
    notify?.()
  }

  function wait(): Promise<void> {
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

    return pending
  }

  return { wait, wake }
}

/** An Error owner can only reveal its layout once every member it would replace is ready. */
class ErrorOwner {
  readonly members: RoutePresentation[] = []

  constructor(
    readonly component?: BoundModule['Error'],
    readonly file?: string,
  ) {}

  readiness(): { status: 'ready' | 'pending' } | FailedSelection {
    let status: 'ready' | 'pending' = 'ready'
    for (const member of this.members) {
      const readiness = member.current()
      if (readiness.status === 'failed') return readiness
      if (readiness.status === 'pending') status = 'pending'
    }

    return { status }
  }
}

/** Each occurrence of a file takes its own snapshot when its default or error presentation begins. */
export class RoutePresentation {
  private presented?: SettledSelection<DocumentState>

  constructor(
    readonly file: string,
    readonly key: string,
    readonly location: RouteLocation,
    readonly module: BoundModule,
    readonly owner: ErrorOwner,
    private readonly selection: ModuleSelection<DocumentState>,
  ) {
    owner.members.push(this)
  }

  current(): ModuleReadiness<DocumentState> {
    return this.presented ?? this.selection.current()
  }

  /** SSR must know the failures an Error region would replace before revealing it. */
  private regionReadiness(): SettledSelection<DocumentState> | { status: 'pending' } {
    if (this.presented) return this.presented

    if (this.module.Error) {
      const group = this.owner.readiness()
      if (group.status === 'failed') return group
      if (group.status === 'pending') return { status: 'pending' }
    }

    const result = this.current()

    // After a shell has streamed, a suspended ancestor may be the only position
    // still able to present the owner's failure. A hidden child can wake it.
    if (result.status === 'pending') {
      const group = this.owner.readiness()
      return group.status === 'failed' ? group : result
    }

    return result
  }

  /** Once delivered, a node keeps the outcome that was used to render it. */
  present(scope: 'region' | 'module' = 'region') {
    const result = scope === 'region' ? this.regionReadiness() : this.current()
    if (result.status !== 'pending') this.presented = result
    return result
  }
}

/**
 * Start one loader per distinct matched file before evaluating any selector. An
 * application can synchronously dispatch from its last loader. Every selector
 * must see that change, including selectors for earlier files in the chain.
 */
export function prepareRouteModules(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  args: LoaderArgs<unknown, DocumentStore>,
  signal: AbortSignal,
) {
  const reader = createPromiseReader()
  const hasSelectors = chain.some(({ file }) => bindings.get(file)!.select)
  const changes = presentationChanges(hasSelectors ? args.store : undefined, signal)
  const root = new ErrorOwner()
  let failRoot!: (value: null) => void
  const rootFailure = new Promise<null>((resolve) => {
    failRoot = resolve
  })

  function onSettle(file: string, result: SettledSelection<DocumentState>) {
    if (signal.aborted) return

    if (result.status === 'failed') {
      console.error(`Module "${file}" failed.`, result.error)
      if (root.readiness().status === 'failed') failRoot(null)
    }

    changes.wake()
  }

  const selections = new Map<string, ModuleSelection<DocumentState>>()
  const { pathname, search } = new URL(args.request.url)
  const parts = pathname.slice(1).split('/')
  let bases: string[] = []
  let owner = root

  const routes = chain.map(({ id, file, pattern, kind }) => {
    const module = bindings.get(file)!
    let selection = selections.get(file)

    if (!selection) {
      const record = startModuleLoader(file, module.loader, args, reader)
      const context = { file, reader, store: args.store, params: args.params, signal }
      selection = new ModuleSelection(record, module.select, context, (result) => onSettle(file, result))
      selections.set(file, selection)
    }

    if (module.Error) owner = new ErrorOwner(module.Error, file)

    // Ancestors only own bindings introduced by their composed pattern. A raw splat
    // pathname also distinguishes an encoded slash from a segment separator.
    const segments = parsePath(pattern)
    const values = segments.flatMap((segment) => {
      if (segment.kind === 'param') return [args.params[segment.name]]
      if (segment.kind === 'splat') return [pathname]
      return []
    })
    if (kind === 'route') {
      // Keep encoded separators intact. A trailing slash in the parent pattern also
      // belongs to its base when a nested route occupies the following segment.
      const length = segments.length - (pattern.endsWith('/') ? 1 : 0)
      const base =
        segments.at(-1)?.kind === 'splat'
          ? pathname
          : '/' + parts.slice(0, length).join('/') + (pattern.endsWith('/') ? '/' : '')
      bases = [...bases, base]
    }
    return new RoutePresentation(
      file,
      JSON.stringify([id, ...values]),
      { pathname, search, bases },
      module,
      owner,
      selection,
    )
  })

  // Establish Error ownership before a selection can report a failure, including
  // failures in descendants that React never reaches.
  for (const selection of selections.values()) selection.current()

  return { routes, waitForChange: changes.wait, rootFailure }
}
