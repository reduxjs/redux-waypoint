import { prepareDestinations } from './destinations'

/** Source-independent input to normalization. Module filenames are opaque strings. */
export type RouteDeclaration =
  | { kind: 'route'; path: string; file: string; children?: readonly RouteDeclaration[] | undefined }
  | { kind: 'layout'; file: string; children: readonly RouteDeclaration[]; path?: never }
  | { kind: 'index'; file: string; path?: never; children?: never }

type AbsolutePath = `/${string}`

/** Mirror composePattern, including its treatment of a parent's trailing slash. */
type Join<Parent extends AbsolutePath, Path extends string> = Parent extends `${string}/`
  ? `${Parent}${Path}`
  : `${Parent}/${Path}`

type PatternOf<Node extends RouteDeclaration, Parent extends AbsolutePath> = Node extends { kind: 'route' }
  ? Join<Parent, Node['path']>
  : Parent

type ChildOf<Node extends RouteDeclaration> = 'children' extends keyof Node
  ? NonNullable<Node['children']>[number]
  : never

/**
 * Distribute over siblings before descending so each filename stays paired with its own composed pattern.
 * For an opaque declaration array or a very deep tree, keep the known prefix and allow any suffix.
 * Keep the pairs structural so an exported manifest can name them without importing private Waypoint types.
 */
type RouteEntries<
  Node extends RouteDeclaration,
  Parent extends AbsolutePath = '/',
  Depth extends unknown[] = [],
> = RouteDeclaration extends Node
  ? { readonly file: string; readonly pattern: Parent | Join<Parent, string> }
  : Node extends unknown
    ? Depth['length'] extends 16
      ? { readonly file: string; readonly pattern: Parent | Join<Parent, string> }
      : | { readonly file: Node['file']; readonly pattern: PatternOf<Node, Parent> }
        | RouteEntries<ChildOf<Node>, PatternOf<Node, Parent>, [...Depth, unknown]>
    : never

/** IDs are positions in one normalized tree. Parents precede their descendants in declaration order. */
type RoutePosition = {
  readonly id: number
  readonly parentId: number | null
  readonly kind: RouteDeclaration['kind']
  /** Public name from the route module, attached to each mount during the application build. */
  readonly routeId?: string | undefined
}

/** A normalized node whose filename can be supplied by any route declaration. */
export type RouteNode<Pattern extends AbsolutePath = AbsolutePath> = RoutePosition & {
  readonly pattern: Pattern
  readonly file: string
}

/**
 * The normalized output shared by route declarations and the application build. A pattern alone leaves the
 * filename open. Inferred manifests carry one file and pattern pair per declaration.
 */
export type RouteManifest<Entry extends AbsolutePath | Pick<RouteNode, 'file' | 'pattern'> = AbsolutePath> =
  readonly (Entry extends AbsolutePath ? RouteNode<Entry> : RoutePosition & Entry)[]

function composePattern(parent: RouteNode['pattern'], path: string): RouteNode['pattern'] {
  if (typeof path !== 'string' || path === '' || path.startsWith('/')) {
    throw new Error(`Expected a nonempty relative route path under "${parent}".`)
  }

  // A parent's trailing slash already separates the child. Keep the child's own trailing slash.
  const separator = parent.endsWith('/') ? '' : '/'
  return `${parent}${separator}${path}`
}

/**
 * Build an ordered tree from route declarations. Layouts and indexes inherit their parent's URL.
 * Follow parentId to recover their enclosing modules even when several nodes share a pattern.
 * Filenames are preserved for build-time resolution. Destinations that can tie for the same URL are rejected here.
 *
 * The inferred manifest pairs each filename with its full pattern for optional registration with `Register.routes`.
 * Beyond the first 16 levels of declarations, TypeScript keeps the known prefix and allows any remaining path.
 */
export function defineRoutes<const Declarations extends readonly RouteDeclaration[]>(
  declarations: Declarations,
): RouteManifest<RouteEntries<Declarations[number]>>
export function defineRoutes(declarations: readonly RouteDeclaration[]): RouteManifest {
  if (!Array.isArray(declarations)) throw new TypeError('defineRoutes expects an array of declarations.')

  const nodes: RouteNode[] = []

  // Seeing a declaration twice along the current branch means its children contain a cycle.
  const ancestors = new Set<RouteDeclaration>()

  /** Visit parents before children so each new node can use its parent's ID and pattern. */
  function visit(siblings: readonly RouteDeclaration[], parent: RouteNode | null): void {
    const parentPattern = parent?.pattern ?? '/'

    for (const declaration of siblings) {
      // JavaScript callers can pass values TypeScript would reject.
      if (!declaration || typeof declaration !== 'object') {
        throw new TypeError(`Expected a route declaration under "${parentPattern}".`)
      }

      const { kind, file } = declaration

      if (kind !== 'route' && kind !== 'layout' && kind !== 'index') {
        throw new Error(`Unknown route declaration kind under "${parentPattern}".`)
      }

      if (typeof file !== 'string' || !file.trim()) {
        throw new TypeError(`Expected a module filename for ${kind} under "${parentPattern}".`)
      }

      if (kind !== 'route' && 'path' in declaration) {
        throw new Error(`A ${kind} cannot declare a path ("${file}").`)
      }

      const pattern = kind === 'route' ? composePattern(parentPattern, declaration.path) : parentPattern
      const node: RouteNode = { id: nodes.length, parentId: parent?.id ?? null, kind, pattern, file }
      nodes.push(node)

      if (kind === 'index') {
        if ('children' in declaration) throw new Error(`An index cannot have children ("${file}").`)
        continue
      }

      // A route may omit its children. A layout must declare them.
      const children = declaration.children
      if (kind === 'route' && children === undefined) continue

      if (!Array.isArray(children)) throw new TypeError(`Expected an array of children for ${kind} "${file}".`)
      if (ancestors.has(declaration)) throw new Error(`Circular route declaration at "${file}".`)

      ancestors.add(declaration)
      visit(children, node)
      ancestors.delete(declaration)
    }
  }

  visit(declarations, null)
  prepareDestinations(nodes)
  return nodes
}
