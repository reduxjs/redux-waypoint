import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { addRelease } from '../changelog'
import { gh, git } from '../commands'
import { ensureDraft, tagCommit } from '../draft'
import { findRelease, releaseParent, validateRelease } from '../github'
import { notesDraft, notesPath } from '../notes'

vi.mock('../commands', () => ({ gh: vi.fn(), git: vi.fn() }))

const repo = 'new-owner/waypoint'
const sha = 'a'.repeat(40)
const before = 'b'.repeat(40)
const release = {
  number: 123,
  title: 'Release v0.10.0',
  base: { ref: 'main' },
  head: { ref: 'release/v0.10.0', repo: { full_name: 'maintainer/fork' } },
  merged_at: '2026-12-01T00:00:00Z',
  merge_commit_sha: sha,
}

beforeEach(() => {
  vi.resetAllMocks()
})

test('recognizes a release PR from a fork at its exact merge, squash or final rebase commit', () => {
  const unrelated = { ...release, head: { ref: 'feature' } }
  vi.mocked(gh).mockReturnValue(JSON.stringify([[unrelated], [release]]))

  expect(findRelease(repo, sha)).toBe('0.10.0')
  expect(gh).toHaveBeenCalledWith('api', `repos/${repo}/commits/${sha}/pulls?per_page=100`, '--paginate', '--slurp')
  expect(findRelease(repo, before)).toBeUndefined()
})

test('ignores direct pushes, unrelated branches, open PRs and other base branches', () => {
  const pulls = [
    { ...release, head: { ref: 'unrelated' } },
    { ...release, merged_at: null },
    { ...release, base: { ref: 'maintenance' } },
  ]
  vi.mocked(gh)
    .mockReturnValueOnce('[[]]')
    .mockReturnValueOnce(JSON.stringify([pulls]))

  expect(findRelease(repo, sha)).toBeUndefined()
  expect(findRelease(repo, sha)).toBeUndefined()
})

test('refuses inconsistent or ambiguous release PRs', () => {
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify([[{ ...release, title: 'Release v0.10.1' }]]))
    .mockReturnValueOnce(JSON.stringify([[release, release]]))

  expect(() => findRelease(repo, sha)).toThrow('matching release branch and title')
  expect(() => findRelease(repo, sha)).toThrow('Multiple release pull requests')
})

test('resolves a normal merge to its first parent and a squash to its only parent', () => {
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify([[release]]))
    .mockReturnValueOnce(JSON.stringify([[release]]))
    .mockReturnValueOnce('[[]]')
  vi.mocked(git)
    .mockReturnValueOnce(`${before} ${'c'.repeat(40)}`)
    .mockReturnValueOnce(before)

  expect(releaseParent(repo, sha, '0.10.0')).toBe(before)
  expect(gh).toHaveBeenCalledTimes(1)
  expect(releaseParent(repo, sha, '0.10.0')).toBe(before)
})

test('walks back a multi-commit rebase until the first commit outside the release PR', () => {
  const first = 'c'.repeat(40)
  const unrelated = { ...release, number: 122 }
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify([[release]]))
    .mockReturnValueOnce(JSON.stringify([[release]]))
    .mockReturnValueOnce(JSON.stringify([[unrelated]]))
  vi.mocked(git).mockReturnValueOnce(first).mockReturnValueOnce(before)

  expect(releaseParent(repo, sha, '0.10.0')).toBe(before)
  expect(gh).toHaveBeenCalledWith('api', `repos/${repo}/commits/${first}/pulls?per_page=100`, '--paginate', '--slurp')
})

test('a tag alone cannot authorize publishing without the corresponding merged PR', () => {
  vi.mocked(gh)
    .mockReturnValueOnce('[[]]')
    .mockReturnValueOnce(JSON.stringify([[release]]))
  expect(() => releaseParent(repo, sha, '0.10.0')).toThrow('Expected a merged release PR')
  expect(() => releaseParent(repo, sha, '0.10.1')).toThrow('Expected a merged release PR')
})

/** Only the release files exist on disk. Simulate the two ends of the push without creating real refs. */
function checkout(version = '0.10.0', previous = '0.9.0') {
  const original = process.cwd()
  const directory = mkdtempSync(join(tmpdir(), 'waypoint-github-release-'))
  onTestFinished(() => {
    process.chdir(original)
    rmSync(directory, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })
  process.chdir(directory)
  vi.stubEnv('GITHUB_REPOSITORY', repo)

  for (const name of ['core', 'server']) {
    mkdirSync(`packages/${name}`, { recursive: true })
    writeFileSync(`packages/${name}/package.json`, JSON.stringify({ name, version }))
  }
  mkdirSync('.github/releases', { recursive: true })
  const entry = { base: repo, version, target: before, changes: [] }
  const data = previous === '0.0.0' ? entry : { ...entry, previous }
  writeFileSync('CHANGELOG.md', addRelease('# Changelog\n', data, '2026-12-01'))

  vi.mocked(git).mockImplementation((command, arg) => {
    if (command === 'rev-parse') return sha
    if (command === 'merge-base') return before
    if (command === 'status') return ''
    if (command === 'show') {
      const name = arg?.split('/')[1]
      return JSON.stringify({ name, version: previous })
    }
    throw new Error(`Unexpected Git command: ${command}`)
  })
}

test('uses the push base for every package and removes only the exact redundant title', () => {
  checkout()
  const path = notesPath('0.10.0')
  writeFileSync(path, '# Redux Waypoint 0.10.0\n\n## Highlights\n\nImproved forms.\n')

  const body = validateRelease('0.10.0', before, sha)
  expect(git).toHaveBeenCalledWith('show', `${before}:packages/core/package.json`)
  expect(git).toHaveBeenCalledWith('show', `${before}:packages/server/package.json`)
  expect(body).toMatch(/^## Highlights\n\nImproved forms\./)
  expect(body).toContain(`https://github.com/${repo}/compare/v0.9.0...v0.10.0`)

  writeFileSync(path, '# Redux Waypoint 0.10.0 highlights\n\nImproved forms.\n')
  expect(validateRelease('0.10.0', before, sha)).toMatch(/^# Redux Waypoint 0.10.0 highlights/)
})

test('rejects a different checkout, stale coverage, missing or incomplete notes, and mixed versions', () => {
  checkout()
  expect(() => validateRelease('0.10.0', before, before)).toThrow('checkout')
  expect(() => validateRelease('0.10.0', before, sha)).toThrow('Expected release notes')
  writeFileSync(notesPath('0.10.0'), notesDraft('0.10.0'))
  expect(() => validateRelease('0.10.0', before, sha)).toThrow('authoring comments')
  writeFileSync('CHANGELOG.md', `## [0.10.0]\n\n<!-- Changes through ${sha} -->\n`)
  expect(() => validateRelease('0.10.0', before, sha)).toThrow('Refresh the changelog')
  writeFileSync('packages/server/package.json', JSON.stringify({ name: 'server', version: '0.9.0' }))
  expect(() => validateRelease('0.10.0', before, sha)).toThrow('Package versions differ')
})

test('a matching PR cannot authorize a version already on main', () => {
  checkout('0.9.0', '0.9.0')
  expect(() => validateRelease('0.9.0', before, sha)).toThrow('greater than')
})

test('an edited comparison cannot bypass editorial notes for a minor release', () => {
  checkout('0.10.1', '0.9.0')
  const edited = { base: repo, version: '0.10.1', previous: '0.10.0', target: before, changes: [] }
  writeFileSync('CHANGELOG.md', addRelease('# Changelog\n', edited, '2026-12-01'))

  expect(() => validateRelease('0.10.1', before, sha)).toThrow('follow 0.9.0')
})

test('validates the initial public release without a previous tag or comparison', () => {
  checkout('0.9.0', '0.0.0')
  writeFileSync(notesPath('0.9.0'), '# Redux Waypoint 0.9.0\n\nWelcome to Waypoint!\n')
  const body = validateRelease('0.9.0', before, sha)

  expect(body).toMatch(/^Welcome to Waypoint!/)
  expect(body).not.toContain('Compare changes')
})

test('creates exactly the requested tag and a stable, unpublished draft', () => {
  vi.mocked(git).mockReturnValue('')
  vi.mocked(gh).mockReturnValueOnce('[[]]')
  ensureDraft(repo, '0.10.0', sha, 'Handwritten notes.')

  expect(gh).toHaveBeenCalledTimes(3)
  expect(gh).toHaveBeenNthCalledWith(1, 'api', `repos/${repo}/releases?per_page=100`, '--paginate', '--slurp')
  expect(gh).toHaveBeenNthCalledWith(
    2,
    'api',
    `repos/${repo}/git/refs`,
    '--method',
    'POST',
    '-f',
    'ref=refs/tags/v0.10.0',
    '-f',
    `sha=${sha}`,
  )
  expect(vi.mocked(gh).mock.calls[2]).toEqual(
    expect.arrayContaining([
      `repos/${repo}/releases`,
      'POST',
      'tag_name=v0.10.0',
      `target_commitish=${sha}`,
      'name=Redux Waypoint 0.10.0',
      'body=Handwritten notes.',
      'draft=true',
      'prerelease=false',
    ]),
  )
})

test('resumes after tag creation, including when an annotated tag points at the same commit', () => {
  vi.mocked(git).mockReturnValue(`${before}\trefs/tags/v0.10.0\n${sha}\trefs/tags/v0.10.0^{}`)
  vi.mocked(gh).mockReturnValueOnce('[[]]')

  expect(tagCommit(repo, 'v0.10.0')).toBe(sha)
  ensureDraft(repo, '0.10.0', sha, 'Notes')
  expect(gh).toHaveBeenCalledTimes(2)
  expect(vi.mocked(gh).mock.calls[1]?.[1]).toBe(`repos/${repo}/releases`)
})

test.each([true, false])('preserves existing GitHub release edits (draft = %s)', (draft) => {
  vi.mocked(git).mockReturnValue(`${sha}\trefs/tags/v0.10.0`)
  const edited = { tag_name: 'v0.10.0', draft, body: 'Maintainer edits' }
  vi.mocked(gh).mockReturnValueOnce(JSON.stringify([[{ tag_name: 'v0.9.0' }], [edited]]))

  ensureDraft(repo, '0.10.0', sha, 'Original text')
  expect(gh).toHaveBeenCalledTimes(1)
})

test('does not move conflicting tags or write anything after a failed release lookup', () => {
  vi.mocked(git).mockReturnValueOnce(`${before}\trefs/tags/v0.10.0`).mockReturnValue('')
  expect(() => ensureDraft(repo, '0.10.0', sha, 'Notes')).toThrow('already points')
  expect(gh).not.toHaveBeenCalled()

  vi.mocked(gh).mockReturnValueOnce('[]').mockReturnValueOnce('[[{"tag_name":"v0.10.0"}]]')
  expect(() => ensureDraft(repo, '0.10.0', sha, 'Notes')).toThrow('Invalid GitHub response')
  expect(() => ensureDraft(repo, '0.10.0', sha, 'Notes')).toThrow('without a corresponding tag')
  expect(gh).toHaveBeenCalledTimes(2)
})

test('refuses a conflicting GitHub release without changing it', () => {
  vi.mocked(git).mockReturnValue(`${sha}\trefs/tags/v0.10.0`)
  vi.mocked(gh).mockReturnValue(JSON.stringify([[{ tag_name: 'v0.10.0', target_commitish: before }]]))
  expect(() => ensureDraft(repo, '0.10.0', sha, 'Notes')).toThrow('different commit')
  expect(gh).toHaveBeenCalledOnce()
})
