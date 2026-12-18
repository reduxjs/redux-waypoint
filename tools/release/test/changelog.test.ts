import type { Change } from '../changes'

import { expect, test } from 'vitest'

import { addRelease, validateReleaseBase } from '../changelog'

const repo = 'owner/waypoint'
const date = '2026-12-17'
const target = 'a'.repeat(40)
const initial = { base: repo, version: '0.9.0', target, changes: [] }
const pull: Change = {
  number: 42,
  title: 'Improve form validation',
  sha: '31415926535',
  url: `https://github.com/${repo}/pull/42`,
  author: 'maintainer',
  labels: ['enhancement'],
}

test('the first public release omits development history', () => {
  expect(addRelease('# Changelog\n', { ...initial, changes: [pull] }, date)).toBe(`# Changelog

## [0.9.0] - 2026-12-17

<!-- Changes through ${target} -->

Initial public release of Redux Waypoint.

[Release notes](https://github.com/owner/waypoint/releases/tag/v0.9.0)
`)
})

test('inserts a new release without reformatting previous entries or duplicating edited ones', () => {
  const intro = '# Changelog\n\nSee our documentation for more details.\n\n'
  const old = '## [0.9.0] - 2026-12-01\n\nThe first release.  \nEdited by hand.\n'
  const commit = {
    sha: 'abcdef12345',
    title: 'Update <Link> and `<Form>`',
    labels: [],
    url: 'https://example.com/commit',
  }

  const release = { base: repo, target, version: '0.9.1', previous: '0.9.0', changes: [commit, pull] }
  const changelog = addRelease(intro + old, release, date)
  expect(changelog).toBe(`${intro}## [0.9.1] - 2026-12-17

<!-- Changes through ${target} -->

### Features

- Improve form validation ([#42](https://github.com/owner/waypoint/pull/42)) by [@maintainer](https://github.com/maintainer)

### Other Changes

- Update \\<Link\\> and \`<Form>\` ([abcdef1](https://example.com/commit))

[Compare changes](https://github.com/owner/waypoint/compare/v0.9.0...v0.9.1)

${old}`)

  const edited = changelog.replace('Improve form validation', 'Clarify error messages')
  expect(() => addRelease(edited, release, date)).toThrow(/already contains/)
})

test('checks the exact main commit recorded for the requested version and rejects ambiguous history', () => {
  const first = addRelease('# Changelog\n', initial, date)
  const next = { ...initial, previous: '0.9.0', version: '0.9.1', target: 'b'.repeat(40) }
  const changelog = addRelease(first, next, date)
  const marker = `<!-- Changes through ${next.target} -->`

  validateReleaseBase(changelog, '0.9.1', next.target)
  expect(() => validateReleaseBase(changelog, '0.9.1', target)).toThrow('Refresh the changelog')
  expect(() => validateReleaseBase(changelog, '0.9.1', 'HEAD')).toThrow('full commit SHA')

  for (const replacement of ['', '<!-- Changes through invalid -->', marker + '\n' + marker]) {
    const edited = changelog.replace(marker, replacement)
    expect(() => validateReleaseBase(edited, '0.9.1', next.target)).toThrow('Refresh the changelog')
  }
})

test('classifies each change once in category order, regardless of label order', () => {
  const examples: [string, ...string[]][] = [
    ['Hidden', 'bug', 'skip-changelog'],
    ['Unknown', 'accessibility'],
    ['Tooling', 'ci'],
    ['Dependency', 'dependencies'],
    ['Docs', 'internal', 'Documentation'],
    ['Faster', 'documentation', 'performance'],
    ['Fix', 'performance', 'fix'],
    ['Feature', 'bug', 'feature'],
    ['Breaking', 'enhancement', 'Breaking Change'],
  ]
  const changes = examples.map(([title, ...labels], index) => ({
    ...pull,
    title,
    labels,
    number: index + 1,
  }))

  const changelog = addRelease(
    '# Changelog\n',
    { base: repo, target, version: '0.10.0', previous: '0.9.0', changes },
    date,
  )
  const outline = changelog.match(/^### .+|^- \w+/gm)
  expect(outline).toEqual([
    '### Breaking Changes',
    '- Breaking',
    '### Features',
    '- Feature',
    '### Bug Fixes',
    '- Fix',
    '### Performance',
    '- Faster',
    '### Documentation',
    '- Docs',
    '### Internal',
    '- Tooling',
    '- Dependency',
    '### Other Changes',
    '- Unknown',
  ])
})
