import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'

import { nextVersion, packageVersion, readPackages, updateVersion } from '../versions'

test.each([
  ['patch', '0.9.1'],
  ['minor', '0.10.0'],
  ['major', '1.0.0'],
  ['0.12.3', '0.12.3'],
])('selects %s from 0.9.0', (selection, expected) => {
  expect(nextVersion('0.9.0', selection)).toBe(expected)
})

test.each(['', 'latest', '0.10', '0.010.0', 'v0.10.0', '0.10.0-rc.1', '0.10.0+build'])(
  'rejects %j as a stable release version',
  (selection) => {
    expect(() => nextVersion('0.9.0', selection)).toThrow('X.Y.Z')
  },
)

test.each(['0.9.0', '0.8.12'])('rejects the non-increasing version %s', (version) => {
  expect(() => nextVersion('0.9.0', version)).toThrow('greater than 0.9.0')
})

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'waypoint-versions-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))

  function add(directory: string, manifest: object) {
    const path = join(root, directory)
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  }

  return { root, add }
}

test('updates only public package versions for the initial release, keeping workspace and catalog references', () => {
  const { root, add } = workspace()
  add('packages/core', { name: '@example/core', version: '0.0.0' })
  add('packages/server', {
    name: '@example/server',
    version: '0.0.0',
    dependencies: { '@example/core': 'workspace:~', cookie: 'catalog:' },
    devDependencies: { '@example/core': 'workspace:*', version: '0.0.0' },
  })
  add('packages/private', { name: 'private', private: true })
  add('examples/app', { name: 'app' })
  add('tools/check', { name: 'check' })
  add('website/docs', { name: 'docs' })

  const packages = readPackages(root)
  expect(packages.map((pkg) => pkg.name)).toEqual(['@example/core', '@example/server'])
  const version = nextVersion(packageVersion(packages), '0.9.0')

  for (const pkg of packages) {
    const updated = updateVersion(pkg, version)
    expect(updated).toBe(pkg.contents.replace('"version": "0.0.0"', '"version": "0.9.0"'))
    writeFileSync(pkg.path, updated)
  }

  expect(packageVersion(readPackages(root))).toBe('0.9.0')
})

test('rejects an empty workspace, an invalid manifest version or mismatched package versions', () => {
  const { root, add } = workspace()
  expect(() => packageVersion(readPackages(root))).toThrow('No publishable packages')

  add('packages/core', { name: 'core', version: '0.9' })
  expect(() => readPackages(root)).toThrow('X.Y.Z')

  add('packages/core', { name: 'core', version: '0.9.0' })
  add('packages/server', { name: 'server', version: '0.9.1' })
  expect(() => packageVersion(readPackages(root))).toThrow('core@0.9.0 and server@0.9.1')
})
