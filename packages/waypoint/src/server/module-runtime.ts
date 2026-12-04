import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs, ParsedInputs } from '../modules/module-types'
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
    readonly boundary?: { component: NonNullable<BoundModule['Error']>; file: string; inputs: ParsedInputs },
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
    readonly inputs: ParsedInputs,
    readonly owner: ErrorOwner,
    private readonly selection: ModuleSelection<DocumentState>,
  ) {}

  current(): ModuleReadiness<DocumentState> {
    return this.presented ?? this.selection.current()
  }

  /** Once delivered, a node keeps the outcome that was used to render it. */
  present(scope: 'region' | 'module' = 'region'): SettledSelection<DocumentState> | { status: 'pending' } {
    if (this.presented) return this.presented

    let result = this.selection.current()

    // A suspended node can show a failure owned by its region even if its own loader never settles.
    // Only SSR waits for the whole region before revealing an otherwise ready Error owner.
    if (result.status === 'pending' || (scope === 'region' && this.module.Error)) {
      const group = this.owner.readiness()

      if (group.status === 'pending') return { status: 'pending' }
      if (group.status === 'failed') result = group
    }

    if (result.status !== 'pending') this.presented = result
    return result
  }
}

/** A route's React key includes its own path bindings. Relative links use the raw
 * URL bases of path-contributing ancestors, including encoded slashes in splats.
 */
function locateRoute(
  node: RouteNode,
  parent: RouteLocation,
  pathSegments: readonly string[],
  params: LoaderArgs<unknown>['params'],
) {
  const { pathname, search } = parent
  const segments = parsePath(node.pattern)
  const bindings = segments.flatMap((segment) => {
    if (segment.kind === 'param') return [params[segment.name]]
    if (segment.kind === 'splat') return [pathname]
    return []
  })

  let bases = parent.bases
  if (node.kind === 'route') {
    // A child's next segment may occupy the position of its parent's trailing slash.
    const trailingSlash = node.pattern.endsWith('/')
    const length = trailingSlash ? segments.length - 1 : segments.length
    const base =
      segments.at(-1)?.kind === 'splat'
        ? pathname
        : '/' + pathSegments.slice(0, length).join('/') + (trailingSlash ? '/' : '')
    bases = [...bases, base]
  }

  return { key: JSON.stringify([node.id, ...bindings]), location: { pathname, search, bases } }
}

/**
 * Start one loader per distinct matched file before evaluating any selector. An
 * application can synchronously dispatch from its last loader. Every selector
 * must see that change, including selectors for earlier files in the chain.
 */
export function prepareRouteModules(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  inputsByFile: ReadonlyMap<string, ParsedInputs>,
  args: Pick<LoaderArgs<unknown, DocumentStore>, 'params' | 'request' | 'store'>,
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
  function loadModuleOnce(file: string, module: BoundModule, inputs: ParsedInputs) {
    const existing = selections.get(file)
    if (existing) return existing

    const record = startModuleLoader(file, module.loader, { ...args, ...inputs }, reader)
    const context = { file, reader, store: args.store, inputs, signal }
    const selection = new ModuleSelection(record, module.select, context, (result) => onSettle(file, result))
    selections.set(file, selection)
    return selection
  }

  const { pathname, search } = new URL(args.request.url)
  const pathSegments = pathname.slice(1).split('/')
  let parent: RouteLocation = { pathname, search, bases: [] }
  let owner = root

  const routes = chain.map((node) => {
    const module = bindings.get(node.file)!
    const inputs = inputsByFile.get(node.file)!
    const selection = loadModuleOnce(node.file, module, inputs)
    if (module.Error) owner = new ErrorOwner({ component: module.Error, file: node.file, inputs })

    const { key, location } = locateRoute(node, parent, pathSegments, args.params)
    parent = location

    const presentation = new RoutePresentation(node.file, key, location, module, inputs, owner, selection)
    owner.members.push(presentation)
    return presentation
  })

  // Establish Error ownership before a selection can report a failure, including
  // failures in descendants that React never reaches.
  for (const selection of selections.values()) selection.current()

  return { routes, waitForChange: changes.wait, rootFailure }
}
