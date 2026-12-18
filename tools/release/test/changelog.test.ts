import type { Change } from '../changes'

import { expect, test } from 'vitest'

import { addRelease } from '../changelog'

const repo = 'owner/waypoint'
const date = '2026-12-17'
const pull: Change = {
  number: 42,
  title: 'Improve form validation',
  sha: '31415926535',
  url: `https://github.com/${repo}/pull/42`,
  author: 'maintainer',
  labels: ['enhancement'],
}

test('the first public release omits development history', () => {
  expect(addRelease('# Changelog\n', repo, '0.9.0', undefined, date, [pull])).toBe(`# Changelog

## [0.9.0] - 2026-12-17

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

  const changelog = addRelease(intro + old, repo, '0.9.1', '0.9.0', date, [commit, pull])
  expect(changelog).toBe(`${intro}## [0.9.1] - 2026-12-17

### Features

- Improve form validation ([#42](https://github.com/owner/waypoint/pull/42)) by [@maintainer](https://github.com/maintainer)

### Other Changes

- Update \\<Link\\> and \`<Form>\` ([abcdef1](https://example.com/commit))

[Compare changes](https://github.com/owner/waypoint/compare/v0.9.0...v0.9.1)

${old}`)

  const edited = changelog.replace('Improve form validation', 'Clarify error messages')
  expect(() => addRelease(edited, repo, '0.9.1', '0.9.0', date, [pull])).toThrow(/already contains/)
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

  const changelog = addRelease('# Changelog\n', repo, '0.10.0', '0.9.0', date, changes)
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
