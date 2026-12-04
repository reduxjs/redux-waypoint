import type { Params } from './params'
import type { RouteDeclaration } from './route-tree'

/**
 * Accept a literal fragment only when prefixing it with a slash forms a valid pattern. Dynamic strings
 * are accepted as is, and defineRoutes validates every composed pattern at runtime.
 */
type RelativePath<Path extends string> = Path extends '' ? never : Params<`/${Path}`> extends never ? never : Path

/** Declare a module at a path relative to its parent, optionally with nested declarations. */
export function route<Path extends string, File extends string, const Children extends readonly RouteDeclaration[]>(
  path: Path & RelativePath<Path>,
  file: File,
  children?: Children,
) {
  return { kind: 'route', path, file, children } as const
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
  // JavaScript callers can still pass a children array.
  if (arguments.length > 1) throw new Error('An index cannot have children.')

  return { kind: 'index', file } as const
}
