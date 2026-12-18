import { existsSync, readFileSync } from 'node:fs'

import { notesPath, renderReleaseBody } from './notes.ts'
import { repository } from './repository.ts'
import { isStableVersion, packageVersion, readPackages } from './versions.ts'

/** At the merged commit, use the release PR's head branch or an explicit expected version. */
export function releaseBody(expected: string) {
  const version = expected.replace(/^release\/v/, '')
  if (!isStableVersion(version)) throw new Error('Expected X.Y.Z or release/vX.Y.Z.')
  if (packageVersion(readPackages()) !== version) throw new Error(`Expected all packages at ${version}.`)

  const repo = process.env.GITHUB_REPOSITORY ?? repository().base
  const changelog = readFileSync('CHANGELOG.md', 'utf8')
  const path = notesPath(version)
  const notes = existsSync(path) ? readFileSync(path, 'utf8') : undefined
  return renderReleaseBody(repo, version, changelog, notes)
}

if (import.meta.main) {
  try {
    process.stdout.write(releaseBody(process.argv[2] ?? ''))
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
