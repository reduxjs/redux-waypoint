import type { RouteNode } from './route-tree'

import { compareSpecificity, prepareDestinations } from './destinations'
import { matchPathSegments, parsePathname } from './path'

export type RouteMatch = { chain: readonly RouteNode[]; params: Record<string, string> }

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
  const destinations = prepareDestinations(nodes).sort(compareSpecificity)

  return (pathname) => {
    const pathnameSegments = parsePathname(pathname)
    if (pathnameSegments === null) return null

    for (const { node, segments } of destinations) {
      const params = matchPathSegments(segments, pathnameSegments)
      if (params !== null) return { chain: ancestorChain(nodes, node), params }
    }

    return null
  }
}
