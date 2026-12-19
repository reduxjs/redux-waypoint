import { beforeEach, expect, test, vi } from 'vitest'

import { authorizeRelease, releaseVersion } from '../automation'
import { gh, git } from '../commands'
import { tagCommit } from '../draft'
import { releaseParent, validateRelease } from '../github'
import { checkUpload } from '../npm-cli'

vi.mock('../commands', () => ({ git: vi.fn(), gh: vi.fn() }))
vi.mock('../draft', () => ({ tagCommit: vi.fn() }))
vi.mock('../github', () => ({ releaseParent: vi.fn(), validateRelease: vi.fn() }))

const repo = 'reduxjs/redux-waypoint'
const sha = 'a'.repeat(40)
const tag = 'v0.9.1'
const project = { full_name: repo, fork: false, visibility: 'public' }
const release = { id: 12, tag_name: tag, published_at: '2026-12-18T13:00:00Z', draft: false, prerelease: false }
const event = { action: 'published', release, sender: { type: 'User' } }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(gh).mockImplementation((_, endpoint) => JSON.stringify(endpoint?.endsWith(repo) ? project : release))
  vi.mocked(git).mockReturnValue(sha)
  vi.mocked(tagCommit).mockReturnValue(sha)
  vi.mocked(releaseParent).mockReturnValue('b'.repeat(40))
})

test('revalidates the original release base and checkout for publication and read-only verification', () => {
  expect(authorizeRelease(repo, tag, sha, event)).toBe('0.9.1')
  expect(authorizeRelease(repo, tag, sha)).toBe('0.9.1')
  expect(releaseParent).toHaveBeenCalledWith(repo, sha, '0.9.1')
  expect(validateRelease).toHaveBeenCalledWith('0.9.1', 'b'.repeat(40), sha)
  expect(git).toHaveBeenCalledWith('merge-base', sha, 'refs/remotes/origin/main')
})

test.each(['0.9.0', 'v0.9', 'v0.9.1-rc.0', 'v0.9.1+build', 'v01.2.3', 'refs/tags/v0.9.0'])('rejects %s', (name) => {
  expect(() => releaseVersion(name)).toThrow('Invalid release tag')
})

test('rejects a fork, a different owner, a private repository or the placeholder version', () => {
  expect(() => authorizeRelease('other-owner/redux-waypoint', tag, sha, event)).toThrow('Only reduxjs')
  expect(() => authorizeRelease(repo, 'v0.0.0', sha, event)).toThrow('placeholder')

  for (const data of [
    { ...project, fork: true },
    { ...project, visibility: 'private' },
  ]) {
    vi.mocked(gh).mockReturnValueOnce(JSON.stringify(data))
    expect(() => authorizeRelease(repo, tag, sha, event)).toThrow('public upstream')
  }
})

test('refuses a moved tag, unrelated history, a different release or an automated publication', () => {
  vi.mocked(tagCommit).mockReturnValueOnce('moved')
  expect(() => authorizeRelease(repo, tag, sha, event)).toThrow('must agree')
  vi.mocked(git).mockReturnValueOnce(sha).mockReturnValueOnce('other')
  expect(() => authorizeRelease(repo, tag, sha, event)).toThrow('outside main')
  expect(() => authorizeRelease(repo, tag, sha, { ...event, release: { ...release, id: 99 } })).toThrow('maintainer')
  expect(() => authorizeRelease(repo, tag, sha, { ...event, sender: { type: 'Bot' } })).toThrow('maintainer')
  expect(validateRelease).not.toHaveBeenCalled()
})

test('rechecks the tag and rejects stale upload plans from earlier attempts', () => {
  const env = { BUILD_ATTEMPT: '1', GITHUB_RUN_ATTEMPT: '1', GITHUB_REF_NAME: tag, GITHUB_SHA: sha }
  checkUpload(env)
  expect(() => checkUpload({ ...env, GITHUB_RUN_ATTEMPT: '2' })).toThrow('Re-run all jobs')

  vi.mocked(tagCommit).mockReturnValueOnce('moved')
  expect(() => checkUpload(env)).toThrow('no longer points')
})
