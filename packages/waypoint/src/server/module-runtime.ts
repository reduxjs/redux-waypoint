import type { Store } from '@reduxjs/toolkit'

import type { LoaderArgs, ParsedInputs } from '../modules/module-types'
import type { ObservedRecord, PromiseReader } from '../modules/promise-reader'
import type { ReadRouteData, RouteRecord } from '../modules/selection'
import type { RouteLocation } from '../navigation/destination'
import type { PathSegment } from '../routing/path'
import type { RouteNode } from '../routing/route-tree'
import type { LoaderAnswer } from './load-module'
import type { BoundModule, DocumentState, DocumentStore } from './module-binding'
import type { FailedSelection, ModuleReadiness, SettledSelection } from './module-selection'

import { createPromiseReader, TrackedPromise } from '../modules/promise-reader'
import { parsePath } from '../routing/path'
import { findMatchedRoute, routesAbove, serverOnlyRouteError } from '../routing/route-lookup'
import { startRouteLoader } from './load-module'
import { ModuleSelection } from './module-selection'
import { answerRoutes } from './route-answer'

/**
 * Render the Error component with the inputs and location of the route that declared it. It can show in a
 * descendant's place, and its relative links still start at the declaring route.
 */
type ErrorBoundary = {
  component: NonNullable<BoundModule['Error']>
  file: string
  inputs: ParsedInputs
  location: RouteLocation
  /** How many routes enclose the occurrence that declares the Error view. The view reads only those routes. */
  depth: number
}
type RegionReadiness = { status: 'ready' | 'pending' } | FailedSelection

/**
 * Which routes of its Error region a ready Error owner waits for before it presents its own view, so that it can show
 * their failures in its place.
 *
 * - `region`: every route in the region. A complete document sends nothing early, and only the server can place an
 *   Error view for a browser without JavaScript.
 * - `boundary`: the routes React reveals together with the owner, because neither the route nor one between them
 *   exports Pending. Waiting for them doesn't delay the page. A route behind a Pending appears later, and its failure
 *   shows the owner's Error where that route would be, even if the failure was known when the owner appeared. React
 *   moves content that arrives after the owner's HTML into place with a script, so without JavaScript the Pending view
 *   can stay. A page whose content must all show without JavaScript asks for a complete document.
 * - `module`: none. A navigation's browser can replace the owner's view when a layout renders the failed route.
 */
export type PresentationScope = 'region' | 'boundary' | 'module'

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

/**
 * The route whose Error view shows the failures of its members: itself and descendants without their own Error. The
 * root owner has no Error view, so the document handler answers its members' failures.
 */
class ErrorOwner {
  readonly members: RoutePresentation[] = []

  constructor(readonly boundary?: ErrorBoundary) {}

  /** Show a known failure in scope even if another loader in scope is still pending. */
  readiness(scope: PresentationScope): RegionReadiness {
    let status: 'ready' | 'pending' = 'ready'
    if (scope === 'module') return { status }

    for (const member of this.members) {
      if (scope === 'boundary' && !member.revealedWithOwner) continue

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
    readonly node: Pick<RouteNode, 'kind' | 'pattern'>,
    readonly file: string,
    readonly key: string,
    readonly location: RouteLocation,
    readonly module: BoundModule,
    readonly inputs: ParsedInputs,
    readonly owner: ErrorOwner,
    /** Whether React reveals this route with its Error owner's view: neither it nor a route between them has Pending. */
    readonly revealedWithOwner: boolean,
    private readonly selection: ModuleSelection<DocumentState>,
  ) {}

  /** Once this node has rendered, reuse its result. Until then, read the current selection. */
  current(): ModuleReadiness<DocumentState> {
    return this.presented ?? this.selection.current()
  }

  /**
   * Save the result when this node is ready to render. While this node is pending, a failure anywhere in its Error
   * region shows in its place, even if its own loader never settles. A ready Error owner first waits for the members
   * in `scope`, so it can show their failures instead of its view.
   */
  present(scope: PresentationScope): SettledSelection<DocumentState> | { status: 'pending' } {
    if (this.presented) return this.presented

    let result = this.selection.current()
    const waitFor = result.status === 'pending' ? 'region' : this.module.Error ? scope : 'module'
    const region = this.owner.readiness(waitFor)

    if (region.status === 'pending') return { status: 'pending' }
    if (region.status === 'failed') result = region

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

/** A dependency that never settles. A route that waits on a failed route above it leaves the failure to that route. */
const failedAbove = new TrackedPromise(new Promise(() => {}))

/**
 * Read a route's loader record for a selector below it. An asynchronous loader's record is a dependency until it
 * settles.
 */
function readLoaderRecord(record: ObservedRecord | Promise<ObservedRecord>, reader: PromiseReader) {
  if (!(record instanceof Promise)) return record.raw

  const dependency = reader.track(record)!

  try {
    return (dependency.read() as ObservedRecord).raw
  } catch (error) {
    // The route's own Error view presents its loader's failure. The selector below it waits until the page ends.
    if (error instanceof TrackedPromise) throw error
    throw failedAbove
  }
}

/**
 * Let each file's selector read the routes above its outermost occurrence. `params` and `search` are ready at once.
 * `loaderData` is read only when the selector asks for it, so a selector waits only for the loaders it reads.
 */
function createRouteLookup(
  chain: readonly RouteNode[],
  inputsByFile: ReadonlyMap<string, ParsedInputs>,
  records: ReadonlyMap<string, ObservedRecord | Promise<ObservedRecord>>,
  reader: PromiseReader,
  browserFiles: ReadonlySet<string>,
) {
  const routeRecords = new Map<string, RouteRecord>()

  function routeRecord(file: string): RouteRecord {
    let routeRecord = routeRecords.get(file)

    if (!routeRecord) {
      const { params, search } = inputsByFile.get(file)!
      routeRecord = {
        params,
        search,
        get loaderData() {
          return readLoaderRecord(records.get(file)!, reader)
        },
      }
      routeRecords.set(file, routeRecord)
    }

    return routeRecord
  }

  return (file: string): ReadRouteData => {
    const above = routesAbove(chain, file)

    return (pattern) => {
      const route = findMatchedRoute(above, pattern)

      // Browser code can't read a server-only route. Fail here too, so the server renders what the browser would.
      if (browserFiles.has(file) && !browserFiles.has(route.file)) throw serverOnlyRouteError(pattern)

      return routeRecord(route.file)
    }
  }
}

/**
 * Start one loader per distinct matched file before evaluating any selector. An
 * application can synchronously dispatch from its last loader. Every selector
 * must see that change, including selectors for earlier files in the chain.
 *
 * `answer` settles once the routes that export `loaderResponse` know how the request is answered. It's undefined when
 * no matched route exports it.
 *
 * `browserFiles` names the route files whose views and selectors also run in the browser.
 */
export function prepareRouteModules(
  chain: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
  inputsByFile: ReadonlyMap<string, ParsedInputs>,
  loaderArgs: Pick<LoaderArgs<unknown, DocumentStore>, 'params' | 'request' | 'store' | 'context'>,
  signal: AbortSignal,
  actionOwners: ReadonlyMap<number, string>,
  browserFiles: ReadonlySet<string> = new Set(),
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
      if (root.readiness('region').status === 'failed') reportRootFailure(null)
    }

    changes.wake()
  }

  const selections = new Map<string, ModuleSelection<DocumentState>>()
  const records = new Map<string, ObservedRecord | Promise<ObservedRecord>>()
  const answers = new Map<string, LoaderAnswer | Promise<LoaderAnswer>>()
  const routeLookup = createRouteLookup(chain, inputsByFile, records, reader, browserFiles)

  /** Reuse the same loader and selection if a second node in the matched chain uses this file. */
  function loadModuleOnce(file: string, module: BoundModule, inputs: ParsedInputs) {
    const existing = selections.get(file)
    if (existing) return existing

    const declared = module.loaderResponse === 'blocking'
    const { record, answer } = startRouteLoader(file, module.loader, { ...loaderArgs, ...inputs }, reader, declared)
    records.set(file, record)
    if (declared) answers.set(file, answer)

    const routeData = routeLookup(file)
    const selectionContext = { file, reader, store: loaderArgs.store, inputs, signal, routeData }
    const selection = new ModuleSelection(record, module.select, selectionContext, (result) => onSettle(file, result))

    selections.set(file, selection)
    return selection
  }

  const { pathname, search } = new URL(loaderArgs.request.url)
  const urlSegments = pathname.slice(1).split('/')
  let parent: RouteLocation = { pathname, search, bases: [] }
  let owner = root
  let revealedWithOwner = true

  const routes = chain.map((node, depth) => {
    const module = bindings.get(node.file)!
    const inputs = inputsByFile.get(node.file)!
    const selection = loadModuleOnce(node.file, module, inputs)

    const { key, location } = locateRoute(node, parent, urlSegments, loaderArgs.params)
    parent = location

    // The nearest ancestor with an Error export handles failures, starting with the node itself. A Pending export
    // after the owner starts a boundary that React can reveal later than the owner's view.
    if (module.Error) {
      owner = new ErrorOwner({ component: module.Error, file: node.file, inputs, location, depth })
      revealedWithOwner = true
    } else if (module.Pending) {
      revealedWithOwner = false
    }

    const actionOwner = actionOwners.get(node.id)
    const presentation = new RoutePresentation(
      actionOwner,
      node,
      node.file,
      key,
      location,
      module,
      inputs,
      owner,
      revealedWithOwner,
      selection,
    )
    owner.members.push(presentation)
    return presentation
  })

  // Establish Error ownership before a selection can report a failure, including
  // failures in descendants that React never reaches.
  for (const selection of selections.values()) selection.current()

  // A route's first occurrence in the chain decides whether an Error view can show its failure.
  const hasErrorView = (file: string) => routes.find((route) => route.file === file)!.owner !== root
  const answer = answers.size
    ? answerRoutes(Array.from(answers, ([file, pending]) => ({ answer: pending, hasErrorView: hasErrorView(file) })))
    : undefined

  return { routes, reader, waitForChange: changes.wait, rootFailure, answer }
}
