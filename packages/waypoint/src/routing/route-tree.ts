import { parsePath } from './path'

/** Source-independent input to normalization. Module filenames are opaque strings. */
export type RouteDeclaration =
  | { kind: 'route'; path: string; file: string; children?: readonly RouteDeclaration[] | undefined }
  | { kind: 'layout'; file: string; children: readonly RouteDeclaration[]; path?: never }
  | { kind: 'index'; file: string; path?: never; children?: never }

/** IDs are positions in one normalized tree. Parents precede their descendants in declaration order. */
export type RouteNode = {
  readonly id: number
  readonly parentId: number | null
  readonly kind: RouteDeclaration['kind']
  readonly pattern: `/${string}`
  readonly file: string
}

/** The normalized output shared by route declarations and the application build. */
export type RouteManifest = readonly RouteNode[]

/** Join a relative route path onto its parent's pattern and validate the complete result. */
function composePattern(parent: RouteNode['pattern'], path: string): RouteNode['pattern'] {
  if (typeof path !== 'string' || path === '' || path.startsWith('/')) {
    throw new Error(`Expected a nonempty relative route path under "${parent}".`)
  }

  // A parent's trailing slash already separates the child. Keep the child's own trailing slash.
  const separator = parent.endsWith('/') ? '' : '/'
  const pattern: RouteNode['pattern'] = `${parent}${separator}${path}`

  // Validate the complete pattern, which also catches a segment placed after an inherited splat.
  parsePath(pattern)

  return pattern
}

/**
 * Build an ordered tree from route declarations. Layouts and indexes inherit their parent's URL.
 * Follow parentId to recover their enclosing modules even when several nodes share a pattern.
 * Filenames are preserved for build-time resolution.
 */
export function defineRoutes(declarations: readonly RouteDeclaration[]): RouteManifest {
  if (!Array.isArray(declarations)) throw new TypeError('defineRoutes expects an array of declarations.')

  const nodes: RouteNode[] = []

  // Declarations on the branch being visited. Meeting one again means the data is circular.
  const ancestors = new Set<RouteDeclaration>()

  /** Validate and append each sibling and its descendants under `parent`, depth first. */
  function visit(siblings: readonly RouteDeclaration[], parent: RouteNode | null): void {
    const parentPattern = parent?.pattern ?? '/'
    let hasIndex = false

    for (const declaration of siblings) {
      // JavaScript callers can bypass the declaration types, so validate the shape at runtime.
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
        if (hasIndex) throw new Error(`Only one index is allowed per parent ("${parentPattern}").`)

        hasIndex = true
        continue
      }

      // Children are optional for a route but required for a layout.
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
  return nodes
}
