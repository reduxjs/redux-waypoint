import { expect, test } from 'vitest'

import { addRelease } from '../changelog'
import { notesDraft, releaseSummary, renderReleaseBody, requiresNotes } from '../notes'

const repo = 'owner/waypoint'
const date = '2026-12-17'
const target = 'a'.repeat(40)
const initial = addRelease('# Changelog\n', { base: repo, target, version: '0.9.0', changes: [] }, date)
const release = { base: repo, target, version: '0.9.1', previous: '0.9.0' }
const patch = addRelease(
  initial,
  {
    ...release,
    changes: [
      { title: 'Document the adapter', sha: 'abcdef12345', url: 'https://example.com', labels: ['documentation'] },
      { title: 'Refresh dependencies', sha: '12345abcdef', url: 'https://example.com', labels: ['dependencies'] },
    ],
  },
  date,
)

test('a routine patch summarizes only its own categories, using the current repository for links', () => {
  const changelog = addRelease(
    patch,
    {
      ...release,
      version: '0.9.2',
      previous: '0.9.1',
      changes: [{ title: 'Fix routing', sha: 'abcde123456', url: 'https://example.com', labels: ['bug'] }],
    },
    date,
  )
  const body = renderReleaseBody('new-owner/new-name', '0.9.1', changelog)

  expect(body).toContain('Redux Waypoint 0.9.1 includes documentation and internal changes.')
  expect(body).not.toContain('bug fixes')
  expect(body).not.toContain('<!--')
  expect(body).toContain('https://github.com/new-owner/new-name/blob/v0.9.1/CHANGELOG.md')
  expect(body).toContain('https://github.com/new-owner/new-name/compare/v0.9.0...v0.9.1')
  expect(body).toContain('https://github.com/new-owner/new-name/graphs/contributors')
  expect(body).toContain('https://waypoint.reduxjs.org/docs/')
  expect(releaseSummary(changelog, '0.9.2')).toContain('bug fixes')
})

test('a patch of unlabeled changes reports the count without implying a bug fix', () => {
  const changelog = addRelease(
    initial,
    {
      ...release,
      changes: [{ title: 'Refresh examples', sha: '12345abcdef', url: 'https://example.com', labels: [] }],
    },
    date,
  )
  expect(releaseSummary(changelog, '0.9.1')).toBe('Redux Waypoint 0.9.1 includes 1 change.')
})

test('editorial Markdown can replace the patch summary with an entirely custom structure', () => {
  const notes = '# Route discovery\n\n## Try it\n\n```sh\n# Run a local server\npnpm dev\n```\n'
  const body = renderReleaseBody(repo, '0.9.1', patch, notes)

  expect(body.startsWith(notes + '\n[Full changelog]')).toBe(true)
  expect(body).not.toContain('internal changes')
  expect(body).toContain('/compare/v0.9.0...v0.9.1')
})

test('the initial release links the changelog without a comparison', () => {
  const body = renderReleaseBody(repo, '0.9.0', initial, 'Welcome to Waypoint!')
  expect(body).toContain('Welcome to Waypoint!')
  expect(body).toContain('/blob/v0.9.0/CHANGELOG.md')
  expect(body).not.toContain('Compare changes')
})

test('requires finished notes for the initial release, minors and majors', () => {
  expect(requiresNotes('0.9.1', '0.9.0')).toBe(false)
  expect(requiresNotes('0.10.0', '0.9.1')).toBe(true)
  expect(requiresNotes('1.0.0', '0.9.1')).toBe(true)

  expect(() => renderReleaseBody(repo, '0.9.0', initial)).toThrow('.github/releases/0.9.0.md')
  const next = addRelease(patch, { ...release, version: '0.10.0', previous: '0.9.1', changes: [] }, date)
  expect(() => renderReleaseBody(repo, '0.10.0', next)).toThrow('.github/releases/0.10.0.md')
})

test('rejects unfinished drafts even for an opt-in patch announcement', () => {
  const draft = notesDraft('0.9.1')
  expect(draft).toContain('# Redux Waypoint 0.9.1')
  expect(draft).toContain('## Highlights')

  for (const unfinished of [
    draft,
    '',
    'Partly done.\n\n<!-- More to come. -->',
    'Intro.\n\n## Highlights',
    '## Empty\n\n## Next\n\nDetails.',
  ]) {
    expect(() => renderReleaseBody(repo, '0.9.1', patch, unfinished)).toThrow('.github/releases/0.9.1.md')
  }
})

test('fails if the intended changelog entry or its comparison is missing', () => {
  expect(() => renderReleaseBody(repo, '0.9.1', initial)).toThrow('CHANGELOG.md')
  expect(() => renderReleaseBody(repo, '0.9.1', patch.replace('Compare changes', 'Removed'))).toThrow('comparison')
  expect(() => renderReleaseBody(repo, '0.9.1', patch.replace('v0.9.0...', 'v0.9.2...'))).toThrow('comparison')
})
