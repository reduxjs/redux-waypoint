import type { Artifact } from '../packages'

import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { verifyProvenance } from '../provenance'
import { checkRegistry } from '../registry'
import { report } from '../summary'

vi.mock('node:timers/promises', () => ({ setTimeout: vi.fn() }))
vi.mock('../provenance', () => ({ verifyProvenance: vi.fn() }))
vi.mock('../summary', () => ({ report: vi.fn() }))

const sha = 'a'.repeat(40)
const bytes = 'packed contents'
const core: Artifact = {
  name: '@reduxjs/waypoint',
  version: '0.10.0',
  path: 'waypoint.tgz',
  integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64'),
}
const npm = 'https://registry.npmjs.org'
const recordUrl = npm + '/@reduxjs%2fwaypoint'
const dist = {
  integrity: core.integrity,
  tarball: npm + '/@reduxjs/waypoint/-/waypoint-0.10.0.tgz',
  attestations: { url: npm + '/-/npm/v1/attestations/@reduxjs%2fwaypoint@0.10.0' },
}
const proof = { attestations: [{ bundle: 'signed' }] }
const request = vi.fn<typeof fetch>()

function inventory(version = core.version, name = core.name) {
  return { name, versions: { [version]: { name, version, dist } }, 'dist-tags': { latest: version } }
}

function missing() {
  return Response.json({ error: 'Not found' }, { status: 404 })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('fetch', request)
  request.mockImplementation(async (url) => {
    if (url === recordUrl) return Response.json(inventory())
    if (url === dist.tarball) return new Response(bytes)
    if (url === dist.attestations.url) return Response.json(proof)
    throw new Error(`Unexpected request to ${url}`)
  })
})

afterEach(() => vi.unstubAllGlobals())

test('resuming a partial release skips only verified packages and keeps missing packages in order', async () => {
  const node = { ...core, name: '@reduxjs/waypoint-node', path: 'node.tgz' }
  const server = { ...core, name: '@reduxjs/waypoint-server', path: 'server.tgz' }
  request.mockResolvedValueOnce(Response.json(inventory('0.9.0', node.name)))
  request.mockResolvedValueOnce(missing())

  expect(await checkRegistry([node, server, core], sha, false)).toEqual([node, server])
  expect(verifyProvenance).toHaveBeenCalledExactlyOnceWith(proof, core, 'reduxjs/redux-waypoint', sha)
  expect(report).toHaveBeenCalledWith(core, 'Skipped (already verified)')
  expect(await checkRegistry([core], sha, false)).toEqual([])
})

test('rejects a published digest mismatch or different downloaded bytes before checking provenance', async () => {
  const changed = { ...core, integrity: 'sha512-' + createHash('sha512').update('changed').digest('base64') }
  await expect(checkRegistry([changed], sha, false)).rejects.toThrow('integrity mismatch')

  request.mockResolvedValueOnce(Response.json(inventory())).mockResolvedValueOnce(new Response('wrong bytes'))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('Downloaded tarball mismatch')
  expect(verifyProvenance).not.toHaveBeenCalled()
})

test('an older release can be verified again but must never move latest backwards', async () => {
  const latest = inventory('0.11.0')
  request.mockResolvedValueOnce(Response.json(latest))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('move latest backwards')

  Object.assign(latest.versions, inventory().versions)
  request.mockResolvedValueOnce(Response.json(latest))
  expect(await checkRegistry([core], sha, true)).toEqual([])
  expect(report).toHaveBeenCalledWith(core, 'Verified')
})

test('latest cannot move backwards even when it points to a prerelease', async () => {
  request.mockResolvedValueOnce(Response.json(inventory('0.11.0-rc.1')))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('move latest backwards')
})

test('the first release allows only an unpublished package or the npm staging placeholder', async () => {
  const initial = { ...core, version: '0.9.0' }
  request.mockResolvedValueOnce(missing())
  expect(await checkRegistry([initial], sha, false)).toEqual([initial])

  const stage = { ...inventory('0.0.0-stage'), 'dist-tags': {} }
  request.mockResolvedValueOnce(Response.json(stage))
  expect(await checkRegistry([initial], sha, false)).toEqual([initial])

  request.mockResolvedValueOnce(Response.json(inventory('0.8.0')))
  await expect(checkRegistry([initial], sha, false)).rejects.toThrow('Unexpected existing package')
})

test('a missing provenance link never counts as a completed upload', async () => {
  const noProof = { name: core.name, version: core.version, dist: { ...dist, attestations: undefined } }
  const record = { ...inventory(), versions: { [core.version]: noProof } }
  request.mockImplementation(async (url) => (url === recordUrl ? Response.json(record) : new Response(bytes)))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('No provenance')
  expect(verifyProvenance).not.toHaveBeenCalled()
})

test('rejects a foreign attestation URL and propagates signature failures', async () => {
  const foreign = { ...dist, attestations: { url: 'https://other.example/proof' } }
  const entry = { name: core.name, version: core.version, dist: foreign }
  request.mockResolvedValueOnce(Response.json({ ...inventory(), versions: { [core.version]: entry } }))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('Unexpected attestation URL')
  expect(request).toHaveBeenCalledTimes(2)

  vi.mocked(verifyProvenance).mockRejectedValueOnce(new Error('Invalid signature'))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('Invalid signature')
  expect(delay).not.toHaveBeenCalled()
})

test('a registry outage, unexpected 404 or authorization error cannot authorize a new upload', async () => {
  request.mockResolvedValueOnce(Response.json({ error: 'Proxy error' }, { status: 404 }))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('Unexpected 404')

  request.mockResolvedValueOnce(new Response(null, { status: 403 }))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('403')

  request.mockImplementation(async () => new Response(null, { status: 503 }))
  await expect(checkRegistry([core], sha, false)).rejects.toThrow('503')
  expect(delay).toHaveBeenCalledTimes(4)
})

test('malformed or inconsistent version inventories cannot authorize a new upload', async () => {
  const older = inventory('0.9.0')
  for (const record of [
    { ...older, name: '@reduxjs/other' },
    { ...older, versions: {} },
    { ...older, versions: { '0.9.0': {} } },
    inventory('invalid'),
    { ...older, 'dist-tags': { latest: '0.11.0' } },
    { ...older, 'dist-tags': {} },
  ]) {
    request.mockImplementation(async () => Response.json(record))
    await expect(checkRegistry([core], sha, false)).rejects.toThrow('Invalid registry')
  }
})

test('verification waits for inventory, latest, tarballs and attestations to propagate', async () => {
  const stale = inventory('0.9.0')
  Object.assign(stale.versions, inventory().versions)
  request
    .mockResolvedValueOnce(missing())
    .mockResolvedValueOnce(Response.json(stale))
    .mockResolvedValueOnce(Response.json(inventory()))
    .mockResolvedValueOnce(missing())
    .mockResolvedValueOnce(Response.json(inventory()))
    .mockResolvedValueOnce(new Response(bytes))
    .mockResolvedValueOnce(missing())

  expect(await checkRegistry([core], sha, true)).toEqual([])
  expect(delay).toHaveBeenCalledTimes(4)
  expect(verifyProvenance).toHaveBeenCalledOnce()
})

test('verification fails after bounded retries if the version stays missing', async () => {
  request.mockImplementation(async () => Response.json(inventory('0.9.0')))
  await expect(checkRegistry([core], sha, true)).rejects.toThrow('Missing')
  expect(request).toHaveBeenCalledTimes(5)
  expect(report).toHaveBeenCalledWith(core, 'Failed registry check')
})
