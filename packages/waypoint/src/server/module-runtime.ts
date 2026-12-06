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

/** Render the Error component with the inputs of the file that declared it. */
type ErrorBoundary = { component: NonNullable<BoundModule['Error']>; file: string; inputs: ParsedInputs }
type RegionReadiness = { status: 'ready' | 'pending' } | FailedSelection

/**
 * Suspended views wait on the same promise. When it resolves, each view reads its selection again to get the
 * current data.
 */
function presentationChanges(store: Store<unknown> | undefined, signal: AbortSignal) {
  let nextChange: Promise<void> | undefined
  let release: (() => void) | undefined

  function wake() {
    release?.()
  }

  /**
   * Wait for a store change, an explicit wake, or cancellation. All views waiting at the same time share this
   * promise.
   */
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

  /** Show a known failure even if another loader in this region is still pending. */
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
    /** The name the browser uses for this node's actions, if its module declares any. */
    readonly actionOwner: string | undefined,
    readonly file: string,
    readonly key: string,
    readonly location: RouteLocation,
    readonly module: BoundModule,
    readonly inputs: ParsedInputs,
    readonly owner: ErrorOwner,
    private readonly selection: ModuleSelection<DocumentState>,
  ) {}

  /** Once this node has rendered, reuse its result. Until then, read the current selection. */
  current(): ModuleReadiness<DocumentState> {
    return this.presented ?? this.selection.current()
  }

  /**
   * Save the result when this node is ready to render. If a child fails while this node is still pending, its
   * boundary can show the error immediately. During SSR, wait before sending a ready boundary's HTML because a
   * later failure could replace it.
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

/**
 * Take the base from the original URL. A splat includes the rest of the pathname with its original slash
 * encoding.
 */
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

  // Only a route adds a level for relative links. Layouts and indexes use their parent's URL.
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
  loaderArgs: Pick<LoaderArgs<unknown, DocumentStore>, 'params' | 'request' | 'store' | 'context'>,
  signal: AbortSignal,
  actionOwners: ReadonlyMap<number, string>,
) {
  const reader = createPromiseReader()

  // A Redux dispatch can change a route's selected props only if the route has a selector.
  const hasSelectors = chain.some(({ file }) => bindings.get(file)!.select)
  const changes = presentationChanges(hasSelectors ? loaderArgs.store : undefined, signal)

  const root = new ErrorOwner()
  let reportRootFailure!: (value: null) => void
  const rootFailure = new Promise<null>((resolve) => {
    reportRootFailure = resolve
  })

  /**
   * Wake waiting views when a selection settles. Log failures and tell the document handler if no boundary can
   * show one.
   */
  function onSettle(file: string, result: SettledSelection<DocumentState>) {
    if (signal.aborted) return

    if (result.status === 'failed') {
      console.error(`Module "${file}" failed.`, result.error)
      if (root.readiness().status === 'failed') reportRootFailure(null)
    }

    changes.wake()
  }

  const selections = new Map<string, ModuleSelection<DocumentState>>()

  /** Reuse the same loader and selection if a second node in the matched chain uses this file. */
  function loadModuleOnce(file: string, module: BoundModule, inputs: ParsedInputs) {
    const existing = selections.get(file)
    if (existing) return existing

    const record = startModuleLoader(file, module.loader, { ...loaderArgs, ...inputs }, reader)
    const selectionContext = { file, reader, store: loaderArgs.store, inputs, signal }
    const selection = new ModuleSelection(record, module.select, selectionContext, (result) => onSettle(file, result))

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

    // The nearest ancestor with an Error export handles failures, starting with the node itself.
    if (module.Error) owner = new ErrorOwner({ component: module.Error, file: node.file, inputs })

    const { key, location } = locateRoute(node, parent, urlSegments, loaderArgs.params)
    parent = location

    const actionOwner = actionOwners.get(node.id)
    const presentation = new RoutePresentation(actionOwner, node.file, key, location, module, inputs, owner, selection)
    owner.members.push(presentation)
    return presentation
  })

  // Establish Error ownership before a selection can report a failure, including
  // failures in descendants that React never reaches.
  for (const selection of selections.values()) selection.current()

  return { routes, reader, waitForChange: changes.wait, rootFailure }
}
