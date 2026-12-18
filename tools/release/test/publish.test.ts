import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'

import { sendPackages } from '../publish'

vi.mock('../summary', () => ({ report: vi.fn(), summary: vi.fn() }))

function fixture(version: string) {
  const directory = mkdtempSync(join(tmpdir(), 'waypoint-publish-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))

  const packages = ['waypoint-node', 'waypoint-server'].map((name) => {
    const path = name + '.tgz'
    writeFileSync(join(directory, path), name)
    const integrity = 'sha512-' + createHash('sha512').update(name).digest('base64')
    return { name: '@reduxjs/' + name, version, path, integrity }
  })
  const npm = vi.fn<(...args: string[]) => string>().mockReturnValue('')
  return { directory, packages, npm, run: (mode: string) => sendPackages(packages, version, mode, directory, npm) }
}

const pending = {
  id: 'c0fbdcc9-d096-486e-aac1-90395c833342',
  packageName: '@reduxjs/waypoint-node',
  tag: 'latest',
  version: '0.9.0',
}

test('direct publishing submits exactly the validated bytes in order, with no lifecycle scripts', () => {
  const { directory, run, npm } = fixture('0.9.1')
  run('publish')
  expect(npm.mock.calls).toEqual(
    ['waypoint-node', 'waypoint-server'].map((name) => [
      'publish',
      join(directory, name + '.tgz'),
      '--access',
      'public',
      '--provenance',
      '--ignore-scripts',
    ]),
  )
})

test('an OIDC failure stops immediately and never falls back to a token or staging', () => {
  const { run, npm } = fixture('0.10.0')
  npm.mockImplementation(() => {
    throw new Error('Unauthorized')
  })
  expect(() => run('publish')).toThrow('Unauthorized')
  expect(npm).toHaveBeenCalledOnce()
  expect(() => run('stage')).toThrow('Unexpected publishing mode')
})

test('all downloaded artifacts must still match the plan before the first write', () => {
  const { directory, run, npm } = fixture('1.0.0')
  writeFileSync(join(directory, 'waypoint-server.tgz'), 'different')
  expect(() => run('publish')).toThrow('integrity')
  expect(npm).not.toHaveBeenCalled()
})

test('only the initial version stages, skipping matching pending versions', () => {
  const { directory, run, npm } = fixture('0.9.0')
  expect(() => run('publish')).toThrow('Unexpected publishing mode')
  npm.mockReturnValueOnce(JSON.stringify([pending])).mockImplementationOnce(() => {
    writeFileSync(join(directory, 'pending.tgz'), 'waypoint-node')
    return 'pending.tgz'
  })
  run('stage')
  expect(npm.mock.calls).toEqual([
    ['stage', 'list', '--json'],
    ['stage', 'download', pending.id],
    [
      'stage',
      'publish',
      join(directory, 'waypoint-server.tgz'),
      '--access',
      'public',
      '--provenance',
      '--ignore-scripts',
    ],
  ])
})

test('conflicting stages or unexpected staged bytes require review before any more uploads', () => {
  const { directory, run, npm } = fixture('0.9.0')
  npm.mockReturnValueOnce(JSON.stringify([{ ...pending, tag: 'other' }]))
  expect(() => run('stage')).toThrow('Conflicting stage')
  npm.mockReturnValueOnce(JSON.stringify([pending])).mockImplementationOnce(() => {
    writeFileSync(join(directory, 'pending.tgz'), 'other')
    return 'pending.tgz'
  })
  expect(() => run('stage')).toThrow('integrity')
  expect(npm.mock.calls.some((args) => args.includes('publish'))).toBe(false)
})
