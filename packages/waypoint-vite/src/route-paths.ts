import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

/** Includes the parent directory itself. */
export function containsPath(parent: string, path: string) {
  const relativePath = relative(parent, path)
  const leavesParent = relativePath === '..' || relativePath.startsWith('..' + sep)

  return !leavesParent && !isAbsolute(relativePath)
}

/** Requires a path strictly below the parent directory. */
export function isBeneath(parent: string, path: string) {
  return containsPath(parent, path) && relative(parent, path) !== ''
}

/** Skip dotfiles, hidden directories, and `node_modules` during discovery and file watching. */
export function isIgnoredEntry(name: string) {
  return name.startsWith('.') || name === 'node_modules'
}

/**
 * Resolve existing ancestors even when a configured directory has yet to be created.
 * lstat distinguishes a missing component from a dangling link, which must fail resolution.
 */
export function physicalPath(path: string): string {
  const parent = dirname(path)
  const isFilesystemRoot = parent === path

  if (isFilesystemRoot || lstatSync(path, { throwIfNoEntry: false })) return realpathSync.native(path)

  return join(physicalPath(parent), basename(path))
}

/** Includes equal paths as well as a directory and its descendant. */
function pathsOverlap(left: string, right: string) {
  return containsPath(left, right) || containsPath(right, left)
}

/** Validate each scan, including the first scan after a missing directory appears in development. */
export function validateModuleDirectory(root: string, directory: string, publicDir?: string, label = 'routesDir') {
  const actualRoot = physicalPath(root)
  const actualDir = physicalPath(directory)

  if (!isBeneath(actualRoot, actualDir)) {
    throw new Error(
      `Waypoint ${label} "${directory}" must resolve beneath the Vite root. It resolves to "${actualDir}".`,
    )
  }

  if (!publicDir) return

  // Check both paths as written and after resolving symlinks. Either can put route sources inside the public
  // directory.
  if (pathsOverlap(publicDir, directory) || pathsOverlap(physicalPath(publicDir), actualDir)) {
    throw new Error(`Waypoint ${label} "${directory}" overlaps Vite's public directory, which copies files verbatim.`)
  }
}
