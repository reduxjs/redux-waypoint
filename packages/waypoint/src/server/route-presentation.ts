import type { Store } from '@reduxjs/toolkit'

import type { RawParams, UrlInputs } from '../modules/module-types'
import type { PromiseReader } from '../modules/promise-reader'
import type { ReadRouteData, RouteRecord } from '../modules/selection-observer'
import type { RouteLocation } from '../navigation/destination'
import type { PathSegment } from '../routing/path'
import type { RoutePlace } from '../routing/route-lookup'
import type { RouteNode } from '../routing/route-tree'
import type { MatchedRoute, RouteOccurrence } from './matched-route'
import type { BoundModule, DocumentState } from './module-binding'
import type { ActivePage } from './request-lifetime'
import type { LoadedModule } from './route-answer'
import type { FailedSelection, ModuleReadiness, SettledSelection } from './selection-readiness'

import { TrackedPromise } from '../modules/promise-reader'
import { parsePath } from '../routing/path'
import { findMatchedRoute, serverOnlyRouteError } from '../routing/route-lookup'
import { ModuleSelection } from './selection-readiness'

/**
 * Render the ErrorBoundary component with the location of the route that declared it. It can show in a
 * descendant's place, and its relative links still start at the declaring route.
 */
type ErrorBoundary = {
  component: NonNullable<BoundModule['ErrorBoundary']>
  file: string
  location: RouteLocation
  /** How many routes enclose the occurrence that declares the ErrorBoundary. The view reads only those routes. */
  depth: number
}
type RegionReadiness = { status: 'ready' | 'pending' } | FailedSelection

/**
 * Which members of the error region a ready route with an ErrorBoundary waits for before presenting its view.
 *
 * - `region`: every route in the region. A complete document sends nothing early, and only the server can place an
 *   ErrorBoundary for a browser without JavaScript.
 * - `boundary`: the routes React reveals with the declaring route. A Pending on a descendant or between the two
 *   routes lets that descendant appear later. Its failure shows the ErrorBoundary there, even if the failure
 *   was known when the declaring route appeared.
 *   React moves late content into place with a script, so without JavaScript the Pending view can stay.
 *   A page whose content must all show without JavaScript asks for a complete document.
 * - `module`: none. The browser can replace the declaring route's view when a layout renders the failed route.
 */
export type PresentationScope = 'region' | 'boundary' | 'module'

/**
 * Suspended views wait on the same promise. When it resolves, each view reads its selection again to get the
 * current data.
 */
function presentationChanges(store: Store<unknown> | undefined, selectionSignal: AbortSignal) {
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
    selectionSignal.throwIfAborted()

    nextChange ??= new Promise<void>((resolve) => {
      const state = store?.getState()
      const unsubscribe = store?.subscribe(() => {
        if (!Object.is(state, store.getState())) wake()
      })

      release = () => {
        unsubscribe?.()
        selectionSignal.removeEventListener('abort', wake)
        nextChange = undefined
        release = undefined
        resolve()
      }

      selectionSignal.addEventListener('abort', wake, { once: true })
    })

    return nextChange
  }

  return { wait, wake }
}

/**
 * The matched routes that share an ErrorBoundary. The document handler answers failures in the root region,
 * outside any declared ErrorBoundary.
 */
class ErrorRegion {
  readonly members: RoutePresentation[] = []

  constructor(readonly boundary?: ErrorBoundary) {}

  /** Show a known failure in scope even if another selection in scope is still pending. */
  readiness(scope: PresentationScope): RegionReadiness {
    let status: 'ready' | 'pending' = 'ready'
    if (scope === 'module') return { status }

    for (const member of this.members) {
      if (scope === 'boundary' && !member.revealedWithBoundary) continue

      const readiness = member.current()
      if (readiness.status === 'failed') return readiness
      if (readiness.status === 'pending') status = 'pending'
    }

    return { status }
  }
}

type PresentationModule = {
  record: RouteRecord
  selection: Pick<ModuleSelection<DocumentState>, 'current'>
}

type RoutePresentationOptions = ReturnType<typeof locateRoute> & {
  actionOwnerId: string | undefined
  errorRegion: ErrorRegion
  revealedWithBoundary: boolean
  selection: PresentationModule['selection']
}

/** Each occurrence of a file takes its own snapshot when its default or error presentation begins. */
export class RoutePresentation {
  private presented?: SettledSelection<DocumentState>

  /** The action owner ID the browser sends for this route occurrence. */
  readonly actionOwnerId: string | undefined
  readonly node: RoutePlace
  readonly file: string
  readonly key: string
  readonly location: RouteLocation
  readonly module: BoundModule
  readonly errorRegion: ErrorRegion
  /** Whether React reveals this route with the declaring route's view, or with the document in the root region. */
  readonly revealedWithBoundary: boolean
  private readonly selection: PresentationModule['selection']

  constructor({ node, module }: RouteOccurrence, options: RoutePresentationOptions) {
    const { kind, pattern, routeId } = node

    this.actionOwnerId = options.actionOwnerId
    this.node = routeId === undefined ? { kind, pattern } : { kind, pattern, routeId }
    this.file = node.file
    this.key = options.key
    this.location = options.location
    this.module = module.binding
    this.errorRegion = options.errorRegion
    this.revealedWithBoundary = options.revealedWithBoundary
    this.selection = options.selection
  }

  /** Once this node has rendered, reuse its result. Until then, read the current selection. */
  current(): ModuleReadiness<DocumentState> {
    return this.presented ?? this.selection.current()
  }

  /**
   * Save the result when this node is ready to render. While this node is pending, a failure anywhere in its
   * error region shows in its place, even if its own selection never settles. A route declaring an ErrorBoundary waits
   * for the members in `scope`, so it can show their failures instead of its view.
   */
  present(scope: PresentationScope): SettledSelection<DocumentState> | { status: 'pending' } {
    if (this.presented) return this.presented

    let result = this.selection.current()
    const waitFor = result.status === 'pending' ? 'region' : this.module.ErrorBoundary ? scope : 'module'
    const readiness = this.errorRegion.readiness(waitFor)

    if (readiness.status === 'pending') return { status: 'pending' }
    if (readiness.status === 'failed') result = readiness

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
function locateRoute(node: RouteNode, parent: RouteLocation, urlSegments: readonly string[], params: RawParams) {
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

/** The stable data that descendant selectors can read about this module. */
function routeRecord({ outcome }: LoadedModule, inputs: UrlInputs): RouteRecord {
  return {
    ...inputs,
    get loaderData() {
      // The route's ErrorBoundary presents its loader's failure. The selector below waits until selection ends.
      if (outcome.kind === 'failed') throw failedAbove
      return outcome.record.raw
    },
  }
}

type PresentRouteModulesOptions = {
  route: MatchedRoute
  modules: readonly LoadedModule[]
  page: ActivePage
  reader: PromiseReader
  actionOwnerIds: ReadonlyMap<number, string>
  browserFiles: ReadonlySet<string>
}

/**
 * Present each matched route from its loader's settled outcome. Every loader's top-level result is known, including
 * every dispatch it made, so each selector sees the same store. A record whose selection reads no pending deferred
 * field renders at once, and a failed loader shows its ErrorBoundary without a Pending view first.
 *
 * `browserFiles` names the route files whose views and selectors also run in the browser.
 */
export function presentRouteModules({
  route,
  modules,
  page,
  reader,
  actionOwnerIds,
  browserFiles,
}: PresentRouteModulesOptions) {
  const { chain: occurrences, rawInputs } = route
  const { store, request, selectionSignal } = page
  const { report } = page.lifetime

  // A Redux dispatch can change a route's selected props only if the route has a selector.
  const hasSelectors = modules.some(({ binding }) => binding.select)
  const changes = presentationChanges(hasSelectors ? store : undefined, selectionSignal)

  const rootRegion = new ErrorRegion()
  let reportRootFailure!: (value: null) => void
  const rootFailure = new Promise<null>((resolve) => {
    reportRootFailure = resolve
  })

  /**
   * Wake waiting views when a selection settles. Log failures and tell the document handler if no boundary can
   * show one.
   */
  function onSettle(file: string, result: SettledSelection<DocumentState>) {
    if (selectionSignal.aborted) return

    if (result.status === 'failed') {
      report(result.error, { phase: 'selection', file })
      if (rootRegion.readiness('region').status === 'failed') reportRootFailure(null)
    }

    changes.wake()
  }

  // Each module selects once per store snapshot and sees only the ancestors of its first occurrence.
  const chain = occurrences.map(({ node }) => node)
  const byFile = new Map<string, PresentationModule>()
  for (const module of modules) {
    const { file, binding, outcome, firstDepth } = module
    const above = chain.slice(0, firstDepth)
    const routeData: ReadRouteData = (lookup) => {
      const target = findMatchedRoute(above, lookup)
      if (browserFiles.has(file) && !browserFiles.has(target.file)) throw serverOnlyRouteError(lookup)

      return byFile.get(target.file)!.record
    }

    let selection: PresentationModule['selection']
    if (outcome.kind === 'failed') {
      const failure: FailedSelection = { status: 'failed', error: outcome.error, producer: file }
      selection = { current: () => failure }
    } else {
      const context = { file, reader, store, inputs: rawInputs, signal: selectionSignal, routeData }
      selection = new ModuleSelection(outcome.record, binding.select, context, (result) => onSettle(file, result))
    }

    byFile.set(file, { record: routeRecord(module, rawInputs), selection })
  }

  const { pathname, search } = new URL(request.url)
  const urlSegments = pathname.slice(1).split('/')
  let parent: RouteLocation = { pathname, search, bases: [] }
  const routes: RoutePresentation[] = []

  for (const [depth, occurrence] of occurrences.entries()) {
    const { node, module, boundary } = occurrence
    const { selection } = byFile.get(node.file)!
    const position = locateRoute(node, parent, urlSegments, rawInputs.params)
    parent = position.location

    // Matching identifies the boundary before loaders start. Rendering supplies its location and region members.
    let errorRegion = rootRegion
    if (boundary) {
      errorRegion =
        boundary.depth === depth
          ? new ErrorRegion({ ...boundary, file: node.file, location: position.location })
          : routes[boundary.depth]!.errorRegion
    }

    const revealedWithBoundary =
      boundary?.depth === depth || (!module.binding.Pending && (routes.at(-1)?.revealedWithBoundary ?? true))

    const presentation = new RoutePresentation(occurrence, {
      ...position,
      actionOwnerId: actionOwnerIds.get(node.id),
      errorRegion,
      revealedWithBoundary,
      selection,
    })
    errorRegion.members.push(presentation)
    routes.push(presentation)
  }

  // Fill every error region before a selection can report a failure, including failures in unreached descendants.
  for (const { selection } of byFile.values()) selection.current()

  // A failed loader that no ErrorBoundary can show answers the document with a 500 before its shell is sent.
  if (rootRegion.readiness('region').status === 'failed') reportRootFailure(null)

  return { routes, waitForChange: changes.wait, rootFailure }
}
