import { readReleaseFiles } from './body.ts'
import { checkLockfile, gh, git } from './commands.ts'
import { releaseSummary, renderReleaseBody } from './notes.ts'
import { releaseDestination, repository, upstreamHistory } from './repository.ts'
import { nextVersion, packageVersion, readPackages } from './versions.ts'

/** A retry may already have a local release commit. Never push unrelated commits with it. */
function checkBranch(target: string, head: string, paths: string[]) {
  if (target === head) return
  if (git('merge-base', target, head) !== target) {
    throw new Error('Update the release branch from main before opening the PR.')
  }

  const allowed = new Set(paths.map((path) => path.replaceAll('\\', '/')))
  const changed = git('diff', '--name-only', '--no-renames', '-z', target, head).split('\0')
  for (const path of changed) {
    if (path && !allowed.has(path)) throw new Error(`Unexpected file committed on the release branch: ${path}`)
  }
}

/** Re-stage only release files so edits made after preparation are included in the signed commit. */
function commitRelease(title: string, paths: string[]) {
  git('add', '--', ...paths)
  git('diff', '--cached', '--check', '--', ...paths)
  if (git('diff', '--cached', '--name-only', '--', ...paths)) {
    git('commit', '-S', '-m', title, '--', ...paths)
  }
}

export function publishReleasePR() {
  const branch = git('branch', '--show-current')
  if (!branch.startsWith('release/v')) throw new Error('Run pnpm release first, then publish from the release branch.')

  const packages = readPackages()
  const version = packageVersion(packages)
  if (branch !== `release/v${version}`) throw new Error(`Package version ${version} does not match ${branch}.`)

  const { base, origin } = repository()
  const remote = releaseDestination(base, origin, branch, version)
  const head = git('rev-parse', 'HEAD')
  if (remote && remote !== head) {
    throw new Error(`${branch} already exists on origin with different commits. Reconcile it before retrying.`)
  }

  checkLockfile()
  const { target, previous } = upstreamHistory(base)
  const current = previous ?? '0.0.0'
  nextVersion(current, version)

  const { changelog, notes, path } = readReleaseFiles(version, target)
  renderReleaseBody(base, version, changelog, notes, current)

  const paths = [...packages.map((pkg) => pkg.path), 'CHANGELOG.md']
  if (notes !== undefined) paths.push(path)
  checkBranch(target, head, paths)

  const title = `Release v${version}`
  commitRelease(title, paths)
  if (git('rev-parse', 'HEAD') !== remote) git('push', '--set-upstream', 'origin', branch)

  const source = base === origin ? branch : `${origin.split('/')[0]}:${branch}`
  const url = `https://github.com/${origin}/blob/${branch}`
  const links = [`[Changelog](${url}/CHANGELOG.md)`]
  if (notes !== undefined) links.push(`[Editorial release notes](${url}/${path})`)

  const body = `${releaseSummary(changelog, version)}\n\n${links.join(' · ')}`
  return gh('pr', 'create', '--repo', base, '--base', 'main', '--head', source, '--title', title, '--body', body)
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2) throw new Error('Usage: pnpm release:publish')
    console.log(publishReleasePR())
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
