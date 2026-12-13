import type { RawSearch, UrlInputs } from '../modules/module-types'
import type { RouteMatch } from '../routing/match-routes'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { BoundModule } from './module-binding'

/** Repeated occurrences of a file share loader work and selection. */
export interface MatchedModule {
  file: string
  binding: BoundModule
  firstDepth: number
}

/** A boundary belongs to a particular occurrence, even if its file appears again deeper in the chain. */
type MatchedBoundary = { depth: number; component: NonNullable<BoundModule['ErrorBoundary']> }

export interface RouteOccurrence {
  node: RouteNode
  module: MatchedModule
  boundary: MatchedBoundary | undefined
}

export interface MatchedRoute {
  chain: readonly RouteOccurrence[]
  /** Root-to-leaf order for middleware, loader startup and response precedence. */
  firstOccurrences: readonly RouteOccurrence[]
  rawInputs: UrlInputs
  state: RouteState
}

/** Share each file's binding across occurrences and track the nearest ErrorBoundary for each position. */
export function resolveMatchedRoute(
  match: RouteMatch,
  pathname: string,
  search: RawSearch,
  bindings: ReadonlyMap<string, BoundModule>,
): MatchedRoute {
  const byFile = new Map<string, MatchedModule>()
  let boundary: MatchedBoundary | undefined

  const chain = match.chain.map((node, depth) => {
    const { file } = node
    let module = byFile.get(file)
    if (!module) {
      module = { file, binding: bindings.get(file)!, firstDepth: depth }
      byFile.set(file, module)
    }

    if (module.binding.ErrorBoundary) boundary = { depth, component: module.binding.ErrorBoundary }

    return { node, module, boundary }
  })

  const firstOccurrences = chain.filter(({ module }, depth) => module.firstDepth === depth)
  const state = { pathname, pattern: match.chain.at(-1)!.pattern }

  return { chain, firstOccurrences, rawInputs: { params: match.params, search }, state }
}
