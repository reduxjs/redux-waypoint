import { beforeEach, expect, test, vi } from 'vitest'

import { collectChanges } from '../changes'
import { gh, git } from '../commands'

vi.mock('../commands', () => ({ gh: vi.fn(), git: vi.fn() }))

const repo = 'new-owner/renamed'

function pull(number: number, sha: string, title: string) {
  return {
    number,
    title,
    html_url: `https://github.com/${repo}/pull/${number}`,
    user: { login: 'contributor' },
    labels: [{ name: 'enhancement' }],
    head: { ref: 'feature' },
    merged_at: '2026-12-01T00:00:00Z',
    merge_commit_sha: sha,
  }
}

beforeEach(() => {
  vi.resetAllMocks()
})

test('uses the exact Git range and paginated GitHub associations for squash merges, rebases and direct commits', () => {
  vi.mocked(git).mockReturnValue(
    [
      'target\0squash\0Direct change',
      'squash\0last\0Squashed commits (#2)',
      'last\0first\0Finish feature',
      'first\0previous\0Start feature',
    ].join('\n'),
  )
  const rebased = pull(1, 'last', 'Add a feature')
  const squashed = pull(2, 'squash', 'Fix `Link`')
  const unrelated = pull(3, 'outside', 'Excluded by SHA, despite identical merge time')
  const open = { ...pull(4, 'target', 'Still open'), merged_at: null }
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify([[unrelated, open]]))
    .mockReturnValueOnce(JSON.stringify([[unrelated], [squashed]]))
    .mockReturnValueOnce(JSON.stringify([[rebased]]))
    .mockReturnValueOnce(JSON.stringify([[rebased]]))

  const changes = collectChanges(repo, 'previous', 'target')
  expect(git).toHaveBeenCalledWith('log', '--topo-order', '--format=%H%x00%P%x00%s', 'previous..target')
  expect(gh).toHaveBeenCalledWith('api', `repos/${repo}/commits/squash/pulls?per_page=100`, '--paginate', '--slurp')
  expect(changes).toEqual([
    { title: 'Direct change', sha: 'target', labels: [], url: `https://github.com/${repo}/commit/target` },
    {
      number: 2,
      title: 'Fix `Link`',
      sha: 'squash',
      url: squashed.html_url,
      author: 'contributor',
      labels: ['enhancement'],
    },
    expect.objectContaining({ number: 1, title: 'Add a feature', sha: 'last' }),
  ])
})

test('a PR represents its entire merged branch, including when the PR is skipped', () => {
  vi.mocked(git)
    .mockReturnValueOnce(
      [
        'skip\0merge second\0Merge pull request #2',
        'second\0merge\0Skipped change',
        'merge\0previous first\0Merge pull request #1',
        'first\0previous\0Included change',
      ].join('\n'),
    )
    .mockReturnValueOnce('second')
    .mockReturnValueOnce('first')
  const skipped = { ...pull(2, 'skip', 'Maintenance'), labels: [{ name: 'Skip-Changelog' }] }
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify([[skipped]]))
    .mockReturnValueOnce(JSON.stringify([[pull(1, 'merge', 'Feature')]]))

  expect(collectChanges(repo, 'previous', 'skip')).toEqual([expect.objectContaining({ number: 1 })])
  expect(git).toHaveBeenCalledWith('rev-list', 'skip^1..skip^2')
  expect(gh).toHaveBeenCalledTimes(2)
})

test('a manual merge without a PR keeps direct changes from the merged branch', () => {
  vi.mocked(git).mockReturnValue('merge\0previous side\0Merge branch topic\nside\0previous\0Repair docs')
  vi.mocked(gh).mockReturnValue('[[]]')

  expect(collectChanges(repo, 'previous', 'merge')).toEqual([
    { title: 'Repair docs', sha: 'side', labels: [], url: `https://github.com/${repo}/commit/side` },
  ])
})

test('excludes preparation PRs and direct release commits', () => {
  vi.mocked(git).mockReturnValue(
    ['a\0b\0Edit notes', 'b\0c\0Release v0.9.1 (#2)', 'c\0previous\0Release v0.9.0'].join('\n'),
  )
  const preparation = { ...pull(3, 'a', 'Changed title'), head: { ref: 'release/v0.10.0' } }
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify([[preparation]]))
    .mockReturnValueOnce(JSON.stringify([[pull(2, 'b', 'Release v0.9.1')]]))
    .mockReturnValueOnce('[[]]')

  expect(collectChanges(repo, 'previous', 'a')).toEqual([])
})

test('does not return partial changes if a later GitHub request fails', () => {
  vi.mocked(git).mockReturnValue('a\0b\0One direct change\nb\0previous\0Another change')
  vi.mocked(gh)
    .mockReturnValueOnce('[[]]')
    .mockImplementationOnce(() => {
      throw new Error('API rate limit exceeded')
    })

  expect(() => collectChanges(repo, 'previous', 'a')).toThrow('API rate limit exceeded')
})

test.each(['[]', '{"message":"Not Found"}', '[[{}]]'])('rejects malformed GitHub responses (%s)', (response) => {
  vi.mocked(git).mockReturnValue('target\0previous\0Change')
  vi.mocked(gh).mockReturnValue(response)

  expect(() => collectChanges(repo, 'previous', 'target')).toThrow(/GitHub response|pull request data/)
})
