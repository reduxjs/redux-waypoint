import type { PathSegment } from './path'
import type { RouteNode } from './route-tree'

import { parsePath } from './path'

type Destination = { node: RouteNode; segments: readonly PathSegment[] }

const segmentRank: Record<PathSegment['kind'], number> = { static: 3, param: 2, splat: 1 }

/**
 * Compare segment kinds from left to right. For example, `/files/new` beats `/files/:id`. If the prefixes have
 * equal specificity, prefer an exact ending to a splat, even when the splat could match an empty string.
 */
export function compareSpecificity(left: Destination, right: Destination): number {
  for (const [index, leftSegment] of left.segments.entries()) {
    const rightSegment = right.segments[index]
    if (!rightSegment) break

    const difference = segmentRank[rightSegment.kind] - segmentRank[leftSegment.kind]
    if (difference !== 0) return difference
  }

  return left.segments.length - right.segments.length
}

/**
 * Two patterns of equal rank overlap exactly when their decoded static segments agree. Parameter names don't affect
 * rank: assigning one value to every parameter satisfies even repeated names. JSON keeps segment boundaries intact
 * when a static segment contains a decoded slash. Static strings and numeric ranks are distinct keys.
 */
function patternShape(segments: readonly PathSegment[]): string {
  return JSON.stringify(
    segments.map((segment) => (segment.kind === 'static' ? segment.value : segmentRank[segment.kind])),
  )
}

/**
 * An index supplies the destination for its nearest enclosing route. Walk children before parents to carry that
 * information through pathless layouts. A path-bearing route stops it from reaching the next enclosing route.
 */
function indexedAncestors(nodes: readonly RouteNode[]): Set<number> {
  const indexed = new Set<number>()

  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]!
    if (node.parentId === null) continue

    if (node.kind === 'index' || (node.kind === 'layout' && indexed.has(node.id))) indexed.add(node.parentId)
  }

  return indexed
}

/** Parse and validate the destinations for both route definition and matcher startup from a serialized manifest. */
export function prepareDestinations(nodes: readonly RouteNode[]): Destination[] {
  const indexed = indexedAncestors(nodes)
  const destinations: Destination[] = []
  const byPatternShape = new Map<string, RouteNode>()

  for (const node of nodes) {
    if (node.kind === 'layout' || indexed.has(node.id)) continue

    const segments = parsePath(node.pattern)
    const key = patternShape(segments)
    const previous = byPatternShape.get(key)
    if (previous) {
      throw new Error(
        `Ambiguous routes: "${previous.pattern}" (${previous.file}) and "${node.pattern}" (${node.file}) ` +
          'match with equal specificity.',
      )
    }

    byPatternShape.set(key, node)
    destinations.push({ node, segments })
  }

  return destinations
}
