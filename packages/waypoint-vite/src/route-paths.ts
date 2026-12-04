import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

export function containsPath(parent: string, path: string) {
  const part = relative(parent, path)

  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}

/** Resolve existing ancestors even when a configured directory has yet to be created.
 * lstat distinguishes a missing component from a dangling link, which must fail resolution.
 */
export function physicalPath(path: string): string {
  const parent = dirname(path)

  if (parent === path || lstatSync(path, { throwIfNoEntry: false })) return realpathSync.native(path)

  return join(physicalPath(parent), basename(path))
}

function overlaps(left: string, right: string) {
  return containsPath(left, right) || containsPath(right, left)
}

/** Validate each scan, including the first scan after a missing directory appears in development. */
export function validateModuleDirectory(root: string, directory: string, publicDir?: string, label = 'routesDir') {
  const actualRoot = physicalPath(root)
  const actualDir = physicalPath(directory)

  if (!containsPath(actualRoot, actualDir) || !relative(actualRoot, actualDir)) {
    throw new Error(
      `Waypoint ${label} "${directory}" must resolve beneath the Vite root. It resolves to "${actualDir}".`,
    )
  }

  if (publicDir && (overlaps(publicDir, directory) || overlaps(physicalPath(publicDir), actualDir))) {
    throw new Error(`Waypoint ${label} "${directory}" overlaps Vite's public directory, which copies files verbatim.`)
  }
}
