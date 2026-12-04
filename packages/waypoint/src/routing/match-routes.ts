import type { PathSegment } from './path'
import type { RouteNode } from './route-tree'

import { matchPathSegments, parsePath, parsePathname } from './path'

/** A node that can end a match, with its pattern parsed once when the matcher is created. */
type Destination = { node: RouteNode; segments: readonly PathSegment[] }
type DestinationMatch = Destination & { params: Record<string, string> }
type RouteMatch = { chain: readonly RouteNode[]; params: Record<string, string> }

/** Higher ranks are more specific. */
const segmentRank: Record<PathSegment['kind'], number> = { static: 3, param: 2, splat: 1 }

/**
 * A sort comparator that puts the more specific pattern first. Segment kinds are compared from left
 * to right. After an equally specific prefix, the shorter pattern wins, so an exact ending outranks
 * a terminal splat. The order depends only on the two patterns.
 */
function compareSpecificity(left: Destination, right: Destination): number {
  for (const [index, leftSegment] of left.segments.entries()) {
    const rightSegment = right.segments[index]
    if (!rightSegment) break

    const difference = segmentRank[rightSegment.kind] - segmentRank[leftSegment.kind]
    if (difference !== 0) return difference
  }

  return left.segments.length - right.segments.length
}

/** The closest route above a node, skipping any layouts in between. */
function nearestEnclosingRoute(nodes: readonly RouteNode[], node: RouteNode): RouteNode | undefined {
  let parentId = node.parentId

  while (parentId !== null) {
    const parent = nodes[parentId]!
    if (parent.kind === 'route') return parent

    parentId = parent.parentId
  }

  return undefined
}

/**
 * An index inherits the entire pattern of its nearest route through any intervening layouts.
 * It replaces that route as a destination for precisely the same pathnames. Layouts never end a match.
 */
function prepareDestinations(nodes: readonly RouteNode[]): Destination[] {
  const replacedRouteIds = new Set<number>()

  for (const node of nodes) {
    if (node.kind !== 'index') continue

    const route = nearestEnclosingRoute(nodes, node)
    if (route) replacedRouteIds.add(route.id)
  }

  return nodes
    .filter((node) => node.kind !== 'layout' && !replacedRouteIds.has(node.id))
    .map((node) => ({ node, segments: parsePath(node.pattern) }))
    .sort(compareSpecificity)
}

/**
 * Collect every match that ties for the highest specificity. Because destinations are sorted, the
 * scan stops at the first destination that is less specific than a match already found.
 */
function findBestMatches(
  destinations: readonly Destination[],
  pathnameSegments: readonly string[],
): DestinationMatch[] {
  const bestMatches: DestinationMatch[] = []

  for (const destination of destinations) {
    const best = bestMatches[0]
    if (best && compareSpecificity(best, destination) !== 0) break

    const params = matchPathSegments(destination.segments, pathnameSegments)
    if (params !== null) bestMatches.push({ ...destination, params })
  }

  return bestMatches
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
    const pathnameSegments = parsePathname(pathname)
    if (pathnameSegments === null) return null

    const bestMatches = findBestMatches(destinations, pathnameSegments)
    const best = bestMatches[0]
    if (!best) return null

    if (bestMatches.length > 1) {
      const details = bestMatches.map(({ node }) => `"${node.pattern}" (${node.file}, node ${node.id})`).join(', ')
      throw new Error(`Ambiguous route match for "${pathname}": ${details}.`)
    }

    return { chain: ancestorChain(nodes, best.node), params: best.params }
  }
}
