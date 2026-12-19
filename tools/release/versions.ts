import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import semver from 'semver'

export interface Package {
  path: string
  name: string
  version: string
  contents: string
}

/** Keep package versions, release branches and tags on the same canonical X.Y.Z spelling. */
export function isStableVersion(value: unknown): value is string {
  return typeof value === 'string' && semver.valid(value) === value && !semver.prerelease(value)
}

export function readPackages(root = '.'): Package[] {
  const packages: Package[] = []
  for (const file of globSync('packages/*/package.json', { cwd: root }).sort()) {
    const path = join(root, file)
    const contents = readFileSync(path, 'utf8')
    const manifest: Record<string, unknown> = JSON.parse(contents)
    if (manifest.private) continue

    const { name, version } = manifest
    if (typeof name !== 'string' || !name || !isStableVersion(version)) {
      throw new Error(`Expected a package name and X.Y.Z version in ${path}.`)
    }

    packages.push({ path, name, version, contents })
  }

  return packages
}

export function packageVersion(packages: Package[]): string {
  const [first] = packages
  if (!first) throw new Error('No publishable packages found in packages/*.')

  for (const pkg of packages) {
    if (pkg.version !== first.version) {
      throw new Error(`Package versions differ. Found ${first.name}@${first.version} and ${pkg.name}@${pkg.version}.`)
    }
  }

  return first.version
}

/** pnpm resolves workspace dependencies when packing. Only change the package's own version. */
export function updateVersion(pkg: Package, version: string): string {
  const manifest: Record<string, unknown> = JSON.parse(pkg.contents)
  manifest.version = version
  return JSON.stringify(manifest, null, 2) + '\n'
}

export function nextVersion(current: string, selection: string): string {
  const increment = selection === 'patch' || selection === 'minor' || selection === 'major'
  const version = increment ? semver.inc(current, selection) : selection
  if (!isStableVersion(version)) {
    throw new Error('Choose patch, minor, major or an explicit X.Y.Z version.')
  }
  if (!semver.gt(version, current)) {
    throw new Error(`Release version ${version} must be greater than ${current}.`)
  }
  if (current === '0.0.0' && version !== '0.9.0') {
    throw new Error('Use pnpm release 0.9.0 for the initial public release.')
  }

  return version
}
