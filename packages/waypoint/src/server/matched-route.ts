import type { ParsedInputs, PendingProps } from '../modules/module-types'
import type { RouteMatch } from '../routing/match-routes'
import type { RouteNode } from '../routing/route-tree'
import type { RouteState } from '../store'
import type { BoundModule } from './module-binding'

import { InvalidRouteInput, parseRouteInputs, readSearch } from './route-inputs'

/** Every occurrence of this file shares its inputs, loader work and selection. */
export interface MatchedModule {
  file: string
  binding: BoundModule
  inputs: ParsedInputs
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
  rawInputs: PendingProps
  state: RouteState
}

/** Start validation once per file, then assign each occurrence its nearest error boundary in root-to-leaf order. */
export async function resolveMatchedRoute(
  match: RouteMatch,
  url: URL,
  bindings: ReadonlyMap<string, BoundModule>,
  reportFailure: (error: unknown, file: string) => void,
): Promise<MatchedRoute> {
  const rawInputs = { params: match.params, search: readSearch(url.search) }
  const pending = new Map<string, Promise<MatchedModule>>()

  for (const [depth, { file }] of match.chain.entries()) {
    if (!pending.has(file)) pending.set(file, resolveModule(file, depth))
  }

  const modules = await Promise.all(pending.values())
  const byFile = new Map(modules.map((module) => [module.file, module]))
  let boundary: MatchedBoundary | undefined

  const chain = match.chain.map((node, depth) => {
    const module = byFile.get(node.file)!
    if (module.binding.ErrorBoundary) boundary = { depth, component: module.binding.ErrorBoundary }

    return { node, module, boundary }
  })

  const firstOccurrences = chain.filter(({ module }, depth) => module.firstDepth === depth)
  const state = { pathname: url.pathname, pattern: match.chain.at(-1)!.pattern }

  return { chain, firstOccurrences, rawInputs, state }

  async function resolveModule(file: string, firstDepth: number): Promise<MatchedModule> {
    const binding = bindings.get(file)!

    try {
      const inputs = await parseRouteInputs(file, binding, rawInputs)
      return { file, binding, inputs, firstDepth }
    } catch (error) {
      if (!(error instanceof InvalidRouteInput)) reportFailure(error, file)
      throw error
    }
  }
}
