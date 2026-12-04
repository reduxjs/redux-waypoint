import type { PathSegment } from './path'
import type { RouteNode } from './route-tree'

import { matchPathSegments, parsePath, parsePathname } from './path'

/** Parse each destination's pattern once when building the matcher. */
type Destination = { node: RouteNode; segments: readonly PathSegment[] }
type DestinationMatch = Destination & { params: Record<string, string> }
type RouteMatch = { chain: readonly RouteNode[]; params: Record<string, string> }

/** Compare these ranks at the first segment where two patterns differ. */
const segmentRank: Record<PathSegment['kind'], number> = { static: 3, param: 2, splat: 1 }

/**
 * Compare segment kinds from left to right. For example, `/files/new` beats `/files/:id`. If the prefixes have
 * equal specificity, prefer an exact ending to a splat, even when the splat could match an empty string.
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

/** Walk past pathless layouts to find the nearest parent route. */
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
 * An index matches its parent's URL, even with layouts in between. Use the index as the destination for that
 * URL. Layouts still appear in the matched chain.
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

/** Stop after the best matching rank, but keep every match at that rank so the caller can report ambiguity. */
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
