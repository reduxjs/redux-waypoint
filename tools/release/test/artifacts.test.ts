import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'

import { inspectArtifacts } from '../artifacts'
import { readPackages, updateVersion } from '../versions'

const repository = 'reduxjs/redux-waypoint'
const version = '0.10.0'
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

  function pack(name: string, overrides: Record<string, unknown> = {}, entries = files) {
    const root = `packages/${name}`
    const cwd = `${root}/.artifacts`
    const manifest = JSON.parse(readFileSync(`${root}/package.json`, 'utf8'))
    const paths = [...entries, ...Object.values<string>(manifest.bin ?? {})]
    for (const target of Object.values<string | { import: { types: string; default: string } }>(manifest.exports)) {
      if (typeof target === 'string') paths.push(target)
      else if (target.import.default !== './dist/index.mjs') paths.push(target.import.default, target.import.types)
    }

    const names = paths.map((path) => 'package/' + path.replace(/^\.\//, ''))
    for (const file of names) {
      mkdirSync(dirname(join(cwd, file)), { recursive: true })
      writeFileSync(join(cwd, file), 'fixture')
    }

    const json = JSON.stringify(manifest, (_key, value) => {
      if (value === 'catalog:') return '1.2.3'
      if (value === 'workspace:~') return '~' + version
      if (value === 'workspace:*') return version
      return value
    })
    writeFileSync(`${cwd}/package/package.json`, JSON.stringify({ ...JSON.parse(json), ...overrides }))
    execFileSync('tar', ['-czf', 'package.tgz', 'package/package.json', ...names], { cwd })
  }

  for (const pkg of packages) pack(pkg.name.slice('@reduxjs/'.length))
  return pack
}

test('inspects the five packed packages and hashes their exact bytes in dependency order', () => {
  workspace()
  const artifacts = inspectArtifacts(repository, version)
  const names = artifacts.map(({ name }) => name)
  expect(names).toHaveLength(5)
  expect(names.indexOf('@reduxjs/waypoint-node')).toBeLessThan(names.indexOf('@reduxjs/waypoint-server'))
  expect(names.indexOf('@reduxjs/waypoint')).toBeLessThan(names.indexOf('@reduxjs/waypoint-vite'))

  for (const artifact of artifacts) {
    const path = `packages/${artifact.name.slice('@reduxjs/'.length)}/.artifacts/package.tgz`
    const integrity = 'sha512-' + createHash('sha512').update(readFileSync(path)).digest('base64')
    expect(artifact).toEqual({ name: artifact.name, version, path, integrity })
  }
})

test('rejects a fork or the pre-transfer repository, a version mismatch and unexpected public packages', () => {
  workspace()
  expect(() => inspectArtifacts('timdorr/redux-waypoint', version)).toThrow(repository)
  expect(() => inspectArtifacts(repository, '1.0.0')).toThrow('Expected all packages')

  mkdirSync('packages/extra')
  writeFileSync('packages/extra/package.json', JSON.stringify({ name: '@reduxjs/extra', version }))
  expect(() => inspectArtifacts(repository, version)).toThrow('five public')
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
