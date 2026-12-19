import { existsSync, readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

import { validateReleaseBase } from './changelog.ts'
import { notesPath, renderReleaseBody } from './notes.ts'
import { repository } from './repository.ts'
import { isStableVersion, packageVersion, readPackages } from './versions.ts'

/** Both the local PR and the merged release must use the maintainer's final edits. */
export function readReleaseFiles(version: string, base?: string) {
  const changelog = readFileSync('CHANGELOG.md', 'utf8')
  if (base !== undefined) validateReleaseBase(changelog, version, base)

  const path = notesPath(version)
  const notes = existsSync(path) ? readFileSync(path, 'utf8') : undefined
  return { changelog, notes, path }
}

/** At the merged commit, use the release PR's head branch or an explicit expected version. */
export function releaseBody(expected: string, base?: string, expectedPrevious?: string) {
  const version = expected.replace(/^release\/v/, '')
  if (!isStableVersion(version)) throw new Error('Expected X.Y.Z or release/vX.Y.Z.')
  if (packageVersion(readPackages()) !== version) throw new Error(`Expected all packages at ${version}.`)

  const { changelog, notes } = readReleaseFiles(version, base)
  const repo = process.env.GITHUB_REPOSITORY ?? repository().base
  return renderReleaseBody(repo, version, changelog, notes, expectedPrevious)
}

if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: { base: { type: 'string' } } })
    const [expected] = positionals
    if (!expected || positionals.length !== 1) throw new Error('Usage: pnpm release:body X.Y.Z [--base SHA]')
    process.stdout.write(releaseBody(expected, values.base))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
