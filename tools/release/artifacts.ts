import type { Artifact } from './packages.ts'
import type { Package } from './versions.ts'

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import semver from 'semver'

import { bundledTemplateFiles, templateSources } from '../../packages/create-waypoint/template-sources.ts'
import { packageNames, publishingRepository, tarballIntegrity } from './packages.ts'
import { packageVersion, readPackages } from './versions.ts'

const dependencyFields = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'] as const

interface Manifest extends Record<string, unknown> {
  exports?: Record<string, string | { import: { types: string; default: string } }>
  bin?: Record<string, string>
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

function checkMetadata(pkg: Package, directory: string, source: Manifest, packed: Manifest) {
  const url = `https://github.com/${publishingRepository}`
  const expected = {
    name: pkg.name,
    version: pkg.version,
    repository: { type: 'git', url: `git+${url}.git`, directory },
    homepage: 'https://waypoint.reduxjs.org/',
    bugs: { url: `${url}/issues` },
    publishConfig: { access: 'public', provenance: true },
    exports: source.exports,
    bin: pkg.name === '@reduxjs/create-waypoint' ? { 'create-waypoint': './dist/cli.mjs' } : source.bin,
  }

  if (packed.private) throw new Error(`${pkg.name} is private.`)
  for (const [field, value] of Object.entries(expected)) {
    if (!isDeepStrictEqual(source[field], value) || !isDeepStrictEqual(packed[field], value)) {
      throw new Error(`Incorrect ${field} for ${pkg.name}@${pkg.version}. Expected ${JSON.stringify(value)}.`)
    }
  }
}

/** pnpm must resolve every dependency, including dev dependencies in the packed manifest. */
function checkDependencies(pkg: Package, source: Manifest, packed: Manifest) {
  const internal = new Set<string>()
  const workspace = new Map([
    ['workspace:*', pkg.version],
    ['workspace:~', '~' + pkg.version],
    ['workspace:^', '^' + pkg.version],
  ])

  for (const field of dependencyFields) {
    const expected = source[field] ?? {}
    const actual = packed[field] ?? {}
    if (Object.keys(expected).length !== Object.keys(actual).length) {
      throw new Error(`Unexpected ${field} in ${pkg.name}.`)
    }

    for (const [name, spec] of Object.entries(expected)) {
      const range = actual[name]
      if (!range || !semver.validRange(range)) throw new Error(`Unresolved ${field} entry for ${name} in ${pkg.name}.`)

      if (packageNames.has(name)) {
        const resolved = workspace.get(spec)
        if (!resolved) throw new Error(`Expected a workspace reference to ${name} in ${pkg.name}.`)
        if (range !== resolved) throw new Error(`Incorrect range for ${name} in ${pkg.name}. Expected ${resolved}.`)
        internal.add(name)
      } else if (spec !== 'catalog:' && range !== spec) {
        throw new Error(`Unexpected range for ${name} in ${pkg.name}.`)
      }
    }
  }

  return [...internal]
}

const allowedFiles = [
  'package/package.json',
  'package/LICENSE',
  'package/README.md',
  'package/presets/tsconfig{,.node}.json',
  'package/src/**/*.{ts,tsx}',
  'package/dist/**/*.{mjs,d.mts,mjs.map,d.mts.map}',
]

/** Inspect regular files in the archive without extracting any paths into the checkout. */
function checkFiles(name: string, packed: Manifest, contents: Buffer, templateFiles: Set<string>) {
  const listing = execFileSync('tar', ['-tvzf', '-'], { input: contents, encoding: 'utf8' })
  const files = new Set<string>()
  for (const entry of listing.trimEnd().split(/\r?\n/)) {
    const file = /^-.* (package\/\S+)$/.exec(entry)?.[1]
    if (!file || files.has(file)) throw new Error(`Unexpected file in ${name}: ${entry}`)

    const allowed = file.startsWith('package/dist/templates/')
      ? templateFiles.has(file.slice('package/'.length))
      : allowedFiles.some((pattern) => posix.matchesGlob(file, pattern))
    if (!allowed) {
      throw new Error(`Unexpected file in ${name}: ${entry}`)
    }
    files.add(file)
  }

  const required = ['LICENSE', 'README.md', ...Object.values(packed.bin ?? {})]
  if (name === '@reduxjs/create-waypoint') {
    if (packed.exports !== undefined) throw new Error('create-waypoint is a CLI-only package.')
    required.push(...templateFiles)
  } else if (!packed.exports?.['.']) {
    throw new Error(`Missing main export in ${name}.`)
  }

  for (const [entry, target] of Object.entries(packed.exports ?? {})) {
    if (typeof target === 'string' && entry.endsWith('.json')) {
      required.push(target)
      continue
    }

    const module = typeof target === 'string' ? undefined : target.import
    if (!module?.default?.endsWith('.mjs') || !module.types?.endsWith('.d.mts')) {
      throw new Error(`Expected JavaScript and declarations for ${name} export ${entry}.`)
    }
    required.push(module.default, module.types)
  }

  for (const file of required) {
    if (!files.has(posix.join('package', file))) throw new Error(`Missing ${file} in ${name}.`)
  }
}

function inspectPackage(pkg: Package) {
  const directory = dirname(pkg.path).replaceAll('\\', '/')
  const path = `${directory}/.artifacts/package.tgz`
  const contents = readFileSync(path)
  const json = execFileSync('tar', ['-xOzf', '-', 'package/package.json'], { input: contents, encoding: 'utf8' })
  const source: Manifest = JSON.parse(pkg.contents)
  const packed: Manifest = JSON.parse(json)
  checkMetadata(pkg, directory, source, packed)

  const templates = pkg.name === '@reduxjs/create-waypoint' ? templateSources() : []
  checkFiles(pkg.name, packed, contents, new Set(bundledTemplateFiles(templates)))
  const dependencies = checkDependencies(pkg, source, packed)

  for (const template of templates) {
    const original = readFileSync(join(template.directory, 'package.json'), 'utf8')
    const file = `package/dist/templates/${template.name}/package.json`
    const bundled = execFileSync('tar', ['-xOzf', '-', file], {
      input: contents,
      encoding: 'utf8',
    })
    checkDependencies(
      { ...pkg, name: `${pkg.name} template ${template.name}` },
      JSON.parse(original),
      JSON.parse(bundled),
    )
  }

  const integrity = tarballIntegrity(contents)
  const artifact = { name: pkg.name, version: pkg.version, path, integrity }
  return { artifact, dependencies }
}

/** Validate every tarball from pack:check before publishing any package, then put dependencies first. */
export function inspectArtifacts(repo: string, version: string): Artifact[] {
  if (repo !== publishingRepository) {
    throw new Error(`Expected publishing repository ${publishingRepository}, got ${repo}.`)
  }

  const packages = readPackages()
  const names = new Set(packages.map((pkg) => pkg.name))
  if (packages.length !== packageNames.size || !isDeepStrictEqual(names, packageNames)) {
    throw new Error('Expected the public Redux Waypoint packages listed in tools/release/packages.ts.')
  }
  if (packageVersion(packages) !== version) throw new Error(`Expected all packages at ${version}.`)

  const pending = new Map(packages.map((pkg) => [pkg.name, inspectPackage(pkg)]))
  const ordered: Artifact[] = []
  while (pending.size) {
    const next = [...pending.values()].find(({ dependencies }) => dependencies.every((name) => !pending.has(name)))
    if (!next) throw new Error(`Circular dependencies among ${[...pending.keys()].join(', ')}.`)
    ordered.push(next.artifact)
    pending.delete(next.artifact.name)
  }

  return ordered
}
