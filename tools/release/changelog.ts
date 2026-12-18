import type { Change } from './changes.ts'

/** The first matching category wins, in the same order readers see in the changelog. */
const categories = [
  { title: 'Breaking Changes', labels: ['breaking', 'breaking change', 'breaking-change'] },
  { title: 'Features', labels: ['feature', 'enhancement'] },
  { title: 'Bug Fixes', labels: ['bug', 'fix'] },
  { title: 'Performance', labels: ['performance', 'perf'] },
  { title: 'Documentation', labels: ['documentation', 'docs'] },
  { title: 'Internal', labels: ['dependencies', 'internal', 'ci'] },
  { title: 'Other Changes', labels: [] },
]

function entry(change: Change) {
  const reference = change.number ? `#${change.number}` : change.sha.slice(0, 7)
  const author = change.author ? ` by [@${change.author}](https://github.com/${change.author})` : ''

  // Keep inline code, but prevent a title containing e.g. <Form> from turning into an HTML tag.
  const title = change.title.replace(/`[^`]*`|[<>[\]\\*_~]/g, (part) => (part.startsWith('`') ? part : '\\' + part))
  return `- ${title} ([${reference}](${change.url}))${author}`
}

function changeSections(changes: Change[]) {
  const groups = new Map<string, string[]>()
  for (const change of changes) {
    const labels = change.labels.map((label) => label.toLowerCase().trim())
    if (labels.includes('skip-changelog')) continue

    const category = categories.find((group) => group.labels.some((label) => labels.includes(label)))
    const title = category?.title ?? 'Other Changes'
    const entries = groups.get(title) ?? []
    entries.push(entry(change))
    groups.set(title, entries)
  }

  const sections: string[] = []
  for (const { title } of categories) {
    const entries = groups.get(title)
    if (entries) sections.push(`### ${title}\n\n${entries.join('\n')}`)
  }
  return sections
}

export function releaseSection(changelog: string, version: string) {
  const sections = changelog.split(/^## /m).filter((section) => section.startsWith(`[${version}]`))
  const [section] = sections
  if (!section || sections.length !== 1) throw new Error(`Expected one entry for ${version} in CHANGELOG.md.`)

  return section
}

export function addRelease(
  changelog: string,
  repo: string,
  version: string,
  previous: string | undefined,
  date: string,
  changes: Change[],
): string {
  if (!/^# Changelog\s*$/m.test(changelog)) throw new Error('Expected a # Changelog heading in CHANGELOG.md.')
  if (changelog.split(/^## /m).some((section) => section.startsWith(`[${version}]`))) {
    throw new Error(`CHANGELOG.md already contains an entry for ${version}.`)
  }

  const base = `https://github.com/${repo}`
  const sections = [`## [${version}] - ${date}`]
  if (previous) {
    sections.push(...changeSections(changes), `[Compare changes](${base}/compare/v${previous}...v${version})`)
  } else {
    sections.push('Initial public release of Redux Waypoint.', `[Release notes](${base}/releases/tag/v${version})`)
  }

  // Insert before the first release, leaving the preamble and earlier entries intact.
  const first = changelog.search(/^## \[/m)
  const release = sections.join('\n\n')
  if (first === -1) return `${changelog.trimEnd()}\n\n${release}\n`
  return changelog.slice(0, first) + release + '\n\n' + changelog.slice(first)
}
