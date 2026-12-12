import type { Params } from './params'
import type { RouteDeclaration } from './route-tree'

/**
 * Check a literal route path by adding its leading slash and using the normal pattern grammar. If the path is
 * only known at runtime, `defineRoutes` checks it after combining it with the parent path.
 */
type RelativePath<Path extends string> = Path extends '' ? never : Params<`/${Path}`> extends never ? never : Path

/** Declare a module at a path relative to its parent, optionally with nested declarations. */
export function route<
  Path extends string,
  File extends string,
  const Children extends readonly RouteDeclaration[] | undefined = undefined,
>(
  path: Path & RelativePath<Path>,
  file: File,
  children?: Children,
): {
  readonly kind: 'route'
  readonly path: Path
  readonly file: File
  // Infer children only from the argument. A surrounding declaration array would otherwise give leaves a subtree.
  readonly children: NoInfer<Children> | undefined
} {
  return { kind: 'route', path, file, children }
}

/** Group child declarations under a module that shares its parent's URL. */
export function layout<File extends string, const Children extends readonly RouteDeclaration[]>(
  file: File,
  children: Children,
) {
  return { kind: 'layout', file, children } as const
}

/** Declare the default child at its parent's URL. An index is always a leaf. */
export function index<File extends string>(file: File) {
  // Catch a second argument from JavaScript callers too. An index can't have children.
  if (arguments.length > 1) throw new Error('An index cannot have children.')

  return { kind: 'index', file } as const
}
