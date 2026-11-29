import type { Params } from './params'

import type { RouteDeclaration } from './route-tree'

/** Reuse the absolute path grammar for literal fragments. Composed paths are checked in defineRoutes. */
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
  if (arguments.length > 1) throw new Error('An index cannot have children.')
  return { kind: 'index', file } as const
}
