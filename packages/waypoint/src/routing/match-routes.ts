import type { PathSegment } from './path'
import type { RouteNode } from './route-tree'

import { matchPathSegments, parsePath, parsePathname } from './path'

type Destination = { node: RouteNode; segments: readonly PathSegment[] }
type DestinationMatch = Destination & { params: Record<string, string> }
type RouteMatch = { chain: readonly RouteNode[]; params: Record<string, string> }

const segmentRank = { static: 3, param: 2, splat: 1 }

/**
 * Compare segment kinds from left to right. After an equally specific prefix, an exact ending
 * outranks a terminal splat. The order depends only on the two patterns.
 */
function compareSpecificity(left: Destination, right: Destination): number {
  for (const [index, segment] of left.segments.entries()) {
    const other = right.segments[index]
    if (!other) break

    const difference = segmentRank[other.kind] - segmentRank[segment.kind]
    if (difference !== 0) return difference
  }

  return left.segments.length - right.segments.length
}

/**
 * An index inherits the entire pattern of its nearest route through any intervening layouts.
 * It replaces that route as a destination for precisely the same pathnames.
 */
function prepareDestinations(nodes: readonly RouteNode[]): Destination[] {
  const indexedRoutes = new Set<number>()

  for (const node of nodes) {
    if (node.kind !== 'index') continue

    let parentId = node.parentId
    while (parentId !== null) {
      const parent = nodes[parentId]!

      if (parent.kind === 'route') {
        indexedRoutes.add(parent.id)
        break
      }

      parentId = parent.parentId
    }
  }

  return nodes
    .filter((node) => node.kind !== 'layout' && !indexedRoutes.has(node.id))
    .map((node) => ({ node, segments: parsePath(node.pattern) }))
    .sort(compareSpecificity)
}

/** Parent IDs are manifest positions. Walk only the winning chain, keeping the original node objects. */
function ancestorChain(nodes: readonly RouteNode[], destination: RouteNode): RouteNode[] {
  const chain: RouteNode[] = []
  let node: RouteNode | undefined = destination
  while (node) {
    chain.push(node)
    node = node.parentId === null ? undefined : nodes[node.parentId]
  }
  return chain.reverse()
}

/** Compile the destinations once, then match each original pathname using its decoded segment boundaries. */
export function createRouteMatcher(nodes: readonly RouteNode[]): (pathname: string) => RouteMatch | null {
  const destinations = prepareDestinations(nodes)

  return (pathname) => {
    const parts = parsePathname(pathname)
    if (parts === null) return null

    const bestMatches: DestinationMatch[] = []
    for (const destination of destinations) {
      // Destinations are sorted. Once a match is found, only its peers can make it ambiguous.
      const best = bestMatches[0]
      if (best && compareSpecificity(best, destination) !== 0) break

      const params = matchPathSegments(destination.segments, parts)
      if (params !== null) bestMatches.push({ ...destination, params })
    }

    const best = bestMatches[0]
    if (!best) return null

    if (bestMatches.length > 1) {
      const details = bestMatches.map(({ node }) => `"${node.pattern}" (${node.file}, node ${node.id})`).join(', ')
      throw new Error(`Ambiguous route match for "${pathname}": ${details}.`)
    }

    return { chain: ancestorChain(nodes, best.node), params: best.params }
  }
}
