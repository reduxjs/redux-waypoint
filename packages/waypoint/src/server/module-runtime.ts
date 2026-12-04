import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs, ParsedInputs } from '../modules/module-types'
import type { RouteLocation } from '../navigation/destination'
import type { PathSegment } from '../routing/path'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule, DocumentState, DocumentStore } from './module-binding'
import type { FailedSelection, ModuleReadiness, SettledSelection } from './module-selection'

import { createPromiseReader } from '../modules/promise-reader'
import { parsePath } from '../routing/path'
import { startModuleLoader } from './load-module'
import { ModuleSelection } from './module-selection'

/** An Error owner's component, rendered with the inputs of the module that exports it. */
type ErrorBoundary = { component: NonNullable<BoundModule['Error']>; file: string; inputs: ParsedInputs }
type RegionReadiness = { status: 'ready' | 'pending' } | FailedSelection

/**
 * All suspended views can wait on the same change. A wakeup only signals that a
 * view should check its current selection again. It never carries obsolete data.
 */
function presentationChanges(store: Store<unknown> | undefined, signal: AbortSignal) {
  let nextChange: Promise<void> | undefined
  let release: (() => void) | undefined

  /** Signal a change to every waiting view. */
  function wake() {
    release?.()
  }

  /** Resolve when the store's state changes, the signal aborts, or wake is called. */
  function wait(): Promise<void> {
    signal.throwIfAborted()

    nextChange ??= new Promise<void>((resolve) => {
      const state = store?.getState()
      const unsubscribe = store?.subscribe(() => {
        if (!Object.is(state, store.getState())) wake()
      })

      release = () => {
        unsubscribe?.()
        signal.removeEventListener('abort', wake)
        nextChange = undefined
        release = undefined
        resolve()
      }

      signal.addEventListener('abort', wake, { once: true })
    })

    return nextChange
  }

  return { wait, wake }
}

/** An Error owner can only reveal its layout once every member it would replace is ready. */
class ErrorOwner {
  readonly members: RoutePresentation[] = []

  constructor(readonly boundary?: ErrorBoundary) {}

  /** A failure anywhere in the region takes precedence over members that are still pending. */
  readiness(): RegionReadiness {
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

  /** This node's kept outcome, or its selection's current readiness. */
  current(): ModuleReadiness<DocumentState> {
    return this.presented ?? this.selection.current()
  }

  /**
   * Choose the outcome to render at this node, and keep it once settled. A suspended node can
   * show a failure owned by its region even if its own loader never settles. Only the 'region'
   * scope used for SSR also waits for the whole region before revealing a ready Error owner.
   */
  present(scope: 'region' | 'module' = 'region'): SettledSelection<DocumentState> | { status: 'pending' } {
    if (this.presented) return this.presented

    let result = this.selection.current()
    const consultRegion = result.status === 'pending' || (scope === 'region' && !!this.module.Error)

    if (consultRegion) {
      const region = this.owner.readiness()
      if (region.status === 'pending') return { status: 'pending' }
      if (region.status === 'failed') result = region
    }

    if (result.status !== 'pending') this.presented = result
    return result
  }
}

/** The raw URL prefix covered by a route's pattern. A splat covers the rest of the URL, including encoded slashes. */
function routeBase(
  pattern: string,
  patternSegments: readonly PathSegment[],
  urlSegments: readonly string[],
  pathname: string,
) {
  if (patternSegments.at(-1)?.kind === 'splat') return pathname

  // A child's next segment may occupy the position of its parent's trailing slash.
  const trailingSlash = pattern.endsWith('/')
  const length = trailingSlash ? patternSegments.length - 1 : patternSegments.length

  return '/' + urlSegments.slice(0, length).join('/') + (trailingSlash ? '/' : '')
}

/**
 * A route's React key includes its own path bindings. Relative links use the raw
 * URL bases of path-contributing ancestors, including encoded slashes in splats.
 */
function locateRoute(
  node: RouteNode,
  parent: RouteLocation,
  urlSegments: readonly string[],
  params: LoaderArgs<unknown>['params'],
) {
  const { pathname, search } = parent
  const patternSegments = parsePath(node.pattern)
  const pathBindings = patternSegments.flatMap((segment) => {
    if (segment.kind === 'param') return [params[segment.name]]
    if (segment.kind === 'splat') return [pathname]
    return []
  })

  // Layouts and indexes share their parent's URL, so only routes add a base.
  let bases = parent.bases
  if (node.kind === 'route') {
    bases = [...bases, routeBase(node.pattern, patternSegments, urlSegments, pathname)]
  }

  return { key: JSON.stringify([node.id, ...pathBindings]), location: { pathname, search, bases } }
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
  loaderArgs: Pick<LoaderArgs<unknown, DocumentStore>, 'params' | 'request' | 'store'>,
  signal: AbortSignal,
) {
  const reader = createPromiseReader()

  // Only selectors read Redux state. Without one, a dispatch cannot change any presentation.
  const hasSelectors = chain.some(({ file }) => bindings.get(file)!.select)
  const changes = presentationChanges(hasSelectors ? loaderArgs.store : undefined, signal)

  const root = new ErrorOwner()
  let reportRootFailure!: (value: null) => void
  const rootFailure = new Promise<null>((resolve) => {
    reportRootFailure = resolve
  })

  /** Log a module failure, report an unowned one through rootFailure, and wake waiting views. */
  function onSettle(file: string, result: SettledSelection<DocumentState>) {
    if (signal.aborted) return

    if (result.status === 'failed') {
      console.error(`Module "${file}" failed.`, result.error)
      if (root.readiness().status === 'failed') reportRootFailure(null)
    }

    changes.wake()
  }

  const selections = new Map<string, ModuleSelection<DocumentState>>()

  /** Start a file's loader and selection, reusing them when the file repeats in the chain. */
  function loadModuleOnce(file: string, module: BoundModule, inputs: ParsedInputs) {
    const existing = selections.get(file)
    if (existing) return existing

    const record = startModuleLoader(file, module.loader, { ...loaderArgs, ...inputs }, reader)
    const context = { file, reader, store: loaderArgs.store, inputs, signal }
    const selection = new ModuleSelection(record, module.select, context, (result) => onSettle(file, result))

    selections.set(file, selection)
    return selection
  }

  const { pathname, search } = new URL(loaderArgs.request.url)
  const urlSegments = pathname.slice(1).split('/')
  let parent: RouteLocation = { pathname, search, bases: [] }
  let owner = root

  const routes = chain.map((node) => {
    const module = bindings.get(node.file)!
    const inputs = inputsByFile.get(node.file)!
    const selection = loadModuleOnce(node.file, module, inputs)

    // A module that exports Error owns its own node and the nodes below it, until the next owner.
    if (module.Error) owner = new ErrorOwner({ component: module.Error, file: node.file, inputs })

    const { key, location } = locateRoute(node, parent, urlSegments, loaderArgs.params)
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
