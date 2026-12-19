import MarkdownIt from 'markdown-it'
import semver from 'semver'

import { releaseSection } from './changelog.ts'
import { isStableVersion } from './versions.ts'

export function notesPath(version: string) {
  return `.github/releases/${version}.md`
}

export function requiresNotes(version: string, previous: string | undefined): boolean {
  return !previous || semver.diff(previous, version) !== 'patch'
}

export function notesDraft(version: string): string {
  return `# Redux Waypoint ${version}

<!-- Introduce the release. Remove all comments and any unused sections before opening the PR. -->

## Highlights

<!-- Explain significant features and why they matter. -->

## Breaking Changes

<!-- Explain behavior changes and migration steps. -->

## Other Improvements

<!-- Describe other notable user-facing improvements. -->
`
}

/** A heading can introduce subsections. Only a sibling, a parent or the end of the document closes it. */
function checkNotes(notes: string, version: string) {
  const file = notesPath(version)
  if (notes.includes('<!--')) throw new Error(`Remove authoring comments from ${file}.`)

  const blocks = new MarkdownIt('commonmark')
    .parse(notes, {})
    .filter((token) => token.level === 0 && token.nesting !== -1)
  if (!blocks.length) throw new Error(`Write the release notes in ${file}.`)

  for (const [index, block] of blocks.entries()) {
    if (block.type !== 'heading_open') continue

    const next = blocks[index + 1]
    if (!next || (next.type === 'heading_open' && next.tag <= block.tag)) {
      throw new Error(`Fill in or remove empty sections in ${file}.`)
    }
  }
}

export function releaseSummary(changelog: string, version: string): string {
  const section = releaseSection(changelog, version)
  if (version === '0.9.0') return 'Redux Waypoint 0.9.0 is the first public release.'

  const changes: string[] = []
  for (const [, heading] of section.matchAll(/^### (.+)\r?\n\s*- /gm)) {
    if (heading === 'Internal') changes.push('internal changes')
    else if (heading === 'Performance') changes.push('performance improvements')
    else if (heading) changes.push(heading.toLowerCase())
  }

  if (!changes.length) return `This release updates Redux Waypoint to ${version}.`
  if (changes.length === 1 && changes[0] === 'other changes') {
    const count = section.match(/^- /gm)?.length ?? 0
    return `Redux Waypoint ${version} includes ${count} change${count === 1 ? '' : 's'}.`
  }

  return `Redux Waypoint ${version} includes ${new Intl.ListFormat('en').format(changes)}.`
}

/** Render from the release commit alone, without re-querying GitHub for history or labels. */
export function renderReleaseBody(
  repo: string,
  version: string,
  changelog: string,
  notes?: string,
  expectedPrevious?: string,
): string {
  const section = releaseSection(changelog, version)
  const comparison = section.match(/^\[Compare changes\]\(.*\/compare\/v([\d.]+)\.\.\.v([\d.]+)\)$/m)
  const previous = comparison?.[1]
  if (version === '0.9.0') {
    if (comparison) throw new Error('The first public release has no previous tag.')
  } else if (!isStableVersion(previous) || !semver.lt(previous, version) || comparison?.[2] !== version) {
    throw new Error(`Missing or incorrect comparison for ${version} in CHANGELOG.md.`)
  }

  // An edited comparison must not turn a minor or major release into a patch that can omit editorial notes.
  if (expectedPrevious !== undefined && (previous ?? '0.0.0') !== expectedPrevious) {
    throw new Error(`Expected the changelog for ${version} to follow ${expectedPrevious}.`)
  }

  if (notes !== undefined) checkNotes(notes, version)
  else if (requiresNotes(version, previous)) throw new Error(`Expected release notes in ${notesPath(version)}.`)

  const base = `https://github.com/${repo}`
  const links = [`[Full changelog](${base}/blob/v${version}/CHANGELOG.md)`]
  if (previous) links.push(`[Compare changes](${base}/compare/v${previous}...v${version})`)

  links.push(
    '[Documentation](https://waypoint.reduxjs.org/docs/getting-started/introduction/)',
    `[Contributors](${base}/graphs/contributors)`,
  )

  const body = notes?.trimEnd() ?? releaseSummary(changelog, version)
  return `${body}\n\n${links.join(' · ')}\n`
}
