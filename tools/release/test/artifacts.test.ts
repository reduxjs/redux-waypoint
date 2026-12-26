import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'

import { bundledTemplateFiles, templateSources } from '../../../packages/create-waypoint/template-sources'
import { inspectArtifacts } from '../artifacts'
import { readPackages, updateVersion } from '../versions'

const repository = 'reduxjs/redux-waypoint'
const version = '0.10.0'
const templates = templateSources()
const cliFiles = ['LICENSE', 'README.md', ...bundledTemplateFiles(templates)]
const files = ['LICENSE', 'README.md', 'dist/index.mjs', 'dist/index.d.mts']

/** Use the repository's metadata and package relationships, with small, offline tarballs. */
function workspace() {
  const packages = readPackages()
  const original = process.cwd()
  const directory = mkdtempSync(join(tmpdir(), 'waypoint-artifacts-'))
  onTestFinished(() => {
    process.chdir(original)
    rmSync(directory, { recursive: true, force: true })
  })
  process.chdir(directory)

  for (const pkg of packages) {
    mkdirSync(dirname(pkg.path), { recursive: true })
    writeFileSync(pkg.path, updateVersion(pkg, version))
  }

  function pack(
    name: string,
    overrides: Record<string, unknown> = {},
    entries = name === 'create-waypoint' ? cliFiles : files,
    templateVersions: Record<string, string> = {},
  ) {
    const root = `packages/${name}`
    const cwd = `${root}/.artifacts`
    const manifest = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'))
    const paths = [...entries, ...Object.values<string>(manifest.bin ?? {})]
    for (const target of Object.values<string | { import: { types: string; default: string } }>(
      manifest.exports ?? {},
    )) {
      if (typeof target === 'string') paths.push(target)
      else if (target.import.default !== './dist/index.mjs') paths.push(target.import.default, target.import.types)
    }

    const names = paths.map((path) => 'package/' + path.replace(/^\.\//, ''))
    for (const file of names) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true })
      writeFileSync(join(cwd, file), 'fixture')
    }

    function resolveVersions(manifest: object, release: string) {
      return JSON.stringify(manifest, (_key, value) => {
        if (value === 'catalog:') return '1.2.3'
        if (value === 'workspace:~') return '~' + release
        if (value === 'workspace:*') return release
        return value
      })
    }

    const json = resolveVersions(manifest, version)
    writeFileSync(`${cwd}/package/package.json`, JSON.stringify({ ...JSON.parse(json), ...overrides }))
    if (name === 'create-waypoint') {
      for (const template of templates) {
        const app = JSON.parse(readFileSync(join(template.directory, 'package.json'), 'utf8'))
        const path = `${cwd}/package/dist/templates/${template.name}/package.json`
        writeFileSync(path, resolveVersions(app, templateVersions[template.name] ?? version))
      }
    }
    execFileSync('tar', ['-czf', 'package.tgz', 'package/package.json', ...names], { cwd })
  }

  for (const pkg of packages) pack(pkg.name.slice('@reduxjs/'.length))
  return pack
}

test('inspects the packed CLI and libraries and hashes their exact bytes in dependency order', () => {
  workspace()
  const artifacts = inspectArtifacts(repository, version)
  const names = artifacts.map(({ name }) => name)
  expect(names).toHaveLength(6)
  expect(names.indexOf('@reduxjs/waypoint-vite')).toBeLessThan(names.indexOf('@reduxjs/create-waypoint'))
  expect(names.indexOf('@reduxjs/waypoint-node')).toBeLessThan(names.indexOf('@reduxjs/waypoint-server'))
  expect(names.indexOf('@reduxjs/waypoint')).toBeLessThan(names.indexOf('@reduxjs/waypoint-vite'))

  for (const artifact of artifacts) {
    const path = `packages/${artifact.name.slice('@reduxjs/'.length)}/.artifacts/package.tgz`
    const integrity = 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64')
    expect(artifact).toEqual({ name: artifact.name, version, path, integrity })
  }
})

test('rejects a different repository owner, a version mismatch and unexpected public packages', () => {
  workspace()
  expect(() => inspectArtifacts('other-owner/redux-waypoint', version)).toThrow(repository)
  expect(() => inspectArtifacts(repository, '1.0.0')).toThrow('Expected all packages')

  mkdirSync('packages/extra')
  writeFileSync('packages/extra/package.json', JSON.stringify({ name: '@reduxjs/extra', version }))
  expect(() => inspectArtifacts(repository, version)).toThrow('public Redux Waypoint packages')
})

test.each([
  ['name', '@reduxjs/waypoint'],
  ['version', '0.9.0'],
  ['repository', { type: 'git', url: 'git+https://github.com/fork/project.git' }],
  ['publishConfig', { access: 'public', provenance: false }],
  ['exports', {}],
])('rejects a mismatched packed %s', (field, value) => {
  const pack = workspace()
  pack('waypoint-cloudflare', { [field]: value })
  expect(() => inspectArtifacts(repository, version)).toThrow(`Incorrect ${field}`)
})

test.each([
  ['workspace:~', 'Unresolved dependencies'],
  ['~0.9.0', 'Incorrect range'],
  ['^0.10.0', 'Incorrect range'],
])('rejects an incorrect packed server dependency on waypoint-node at %s', (range, message) => {
  const pack = workspace()
  pack('waypoint-server', { dependencies: { '@reduxjs/waypoint-node': range } })
  expect(() => inspectArtifacts(repository, version)).toThrow(message)
})

test('rejects leftover catalog references in dev dependencies', () => {
  const pack = workspace()
  pack('waypoint-node', { devDependencies: { '@types/node': 'catalog:' } })
  expect(() => inspectArtifacts(repository, version)).toThrow('Unresolved devDependencies')
})

test.each(files)('rejects a tarball missing %s', (file) => {
  const pack = workspace()
  pack(
    'waypoint-cloudflare',
    {},
    files.filter((name) => name !== file),
  )
  expect(() => inspectArtifacts(repository, version)).toThrow(file)
})

test.each(['.npmrc', 'src/.env', 'dist/key.pem', 'tsconfig.json'])('rejects an unexpected %s', (file) => {
  const pack = workspace()
  pack('waypoint-cloudflare', {}, [...files, file])
  expect(() => inspectArtifacts(repository, version)).toThrow(file)
})

test('rejects a CLI with stale Waypoint versions in the bundled template after a release bump', () => {
  const pack = workspace()
  pack('create-waypoint', {}, cliFiles, { minimal: '0.9.0' })
  expect(() => inspectArtifacts(repository, version)).toThrow('Incorrect range for @reduxjs/waypoint')
})

test('requires the create-waypoint executable and bundled template files', () => {
  const pack = workspace()
  pack('create-waypoint', { bin: {} })
  expect(() => inspectArtifacts(repository, version)).toThrow('Incorrect bin')

  pack(
    'create-waypoint',
    {},
    cliFiles.filter((file) => !file.endsWith('_gitignore')),
  )
  expect(() => inspectArtifacts(repository, version)).toThrow('Missing dist/templates/minimal/_gitignore')
})

test('allows only the expected template assets and only in the CLI', () => {
  const pack = workspace()
  pack('waypoint-cloudflare', {}, [...files, 'dist/templates/minimal/package.json'])
  expect(() => inspectArtifacts(repository, version)).toThrow('Unexpected file in @reduxjs/waypoint-cloudflare')

  pack('create-waypoint', {}, [...cliFiles, 'dist/templates/minimal/extra.mjs'])
  expect(() => inspectArtifacts(repository, version)).toThrow('Unexpected file in @reduxjs/create-waypoint')
})

test.each([
  ['forms', 'catalog:', 'Unresolved dependencies'],
  ['streaming', '0.9.0', 'Incorrect range'],
])('checks dependency versions in the %s example', (name, range, error) => {
  const pack = workspace()
  pack('create-waypoint', {}, cliFiles, { [name]: range })
  expect(() => inspectArtifacts(repository, version)).toThrow(new RegExp(`${error}.*template ${name}`))
})

test('requires example assets and rejects extra files in the same directory', () => {
  const pack = workspace()
  const asset = 'dist/templates/storefront/public/camp.svg'
  pack(
    'create-waypoint',
    {},
    cliFiles.filter((file) => file !== asset),
  )
  expect(() => inspectArtifacts(repository, version)).toThrow('Missing ' + asset)

  const extra = 'dist/templates/storefront/public/extra.svg'
  pack('create-waypoint', {}, [...cliFiles, extra])
  expect(() => inspectArtifacts(repository, version)).toThrow(extra)
})
