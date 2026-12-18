import type { ReleaseChanges } from './changelog.ts'
import type { Package } from './versions.ts'

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

import { addRelease, releaseSection } from './changelog.ts'
import { checkLockfile, gh, git } from './commands.ts'
import { notesDraft, notesPath, releaseSummary, renderReleaseBody, requiresNotes } from './notes.ts'
import { checkAvailable, checkClean, releaseHistory } from './repository.ts'
import { packageVersion, readPackages, updateVersion } from './versions.ts'

interface Release extends ReleaseChanges {
  origin: string
  previousCommit?: string
  packages: Package[]
}

interface Options {
  dryRun: boolean
  local: boolean
  notes: boolean
}

function planFiles(release: Release, withNotes: boolean) {
  const { previous, version, packages } = release
  const date = new Date().toISOString().slice(0, 10)
  const current = readFileSync('CHANGELOG.md', 'utf8')
  const changelog = addRelease(current, release, date)
  const files = packages.map((pkg) => ({ path: pkg.path, contents: updateVersion(pkg, version) }))
  files.push({ path: 'CHANGELOG.md', contents: changelog })

  const path = notesPath(version)
  const existing = existsSync(path)
  const editorial = existing || withNotes || requiresNotes(version, previous)
  if (editorial && !existing) files.push({ path, contents: notesDraft(version) })

  return { files, changelog, notes: editorial ? path : undefined }
}

function preview(release: Release, plan: ReturnType<typeof planFiles>) {
  const { base, version, packages } = release
  const { files, changelog, notes } = plan

  console.log(`Redux Waypoint ${packageVersion(packages)} -> ${version}`)
  console.log(`Changes through ${base} main at ${release.target.slice(0, 8)}\n`)
  for (const file of files) console.log(file.path)

  console.log(`\n## ${releaseSection(changelog, version).trimEnd()}\n`)
  if (notes) {
    console.log(`Editorial notes in ${notes}\n`)
    console.log(files.find((file) => file.path === notes)?.contents ?? readFileSync(notes, 'utf8'))
  } else {
    console.log(renderReleaseBody(base, version, changelog))
  }
}

function writeFiles(plan: ReturnType<typeof planFiles>, version: string) {
  const paths: string[] = []
  for (const { path, contents } of plan.files) {
    if (path === plan.notes) mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, contents, { flag: path === plan.notes ? 'wx' : 'w' })
    paths.push(path)
  }

  if (packageVersion(readPackages()) !== version) throw new Error('Package versions do not match the release.')
  checkLockfile()
  git('diff', '--check', 'HEAD', '--', ...paths)
  return paths
}

function openPullRequest(release: Release, branch: string, title: string, summary: string, notes?: string) {
  const { base, origin } = release
  const head = base === origin ? branch : `${origin.split('/')[0]}:${branch}`
  const url = `https://github.com/${origin}/blob/${branch}`
  const links = [`[Changelog](${url}/CHANGELOG.md)`]
  if (notes) links.push(`[Editorial release notes](${url}/${notes})`)

  const body = `${summary}\n\n${links.join(' · ')}`
  return gh('pr', 'create', '--repo', base, '--base', 'main', '--head', head, '--title', title, '--body', body)
}

export function prepare(release: Release, options: Options) {
  const { base, target, version } = release
  const branch = `release/v${version}`
  // A preview from updated main lets maintainers refresh a pending PR without touching its branch.
  if (!options.dryRun) checkAvailable(base, release.origin, branch, version)

  const plan = planFiles(release, options.notes)
  const summary = releaseSummary(plan.changelog, version)
  if (options.dryRun) return preview(release, plan)

  // Recheck after the prompt and GitHub requests. Never reset or reuse a partially prepared branch.
  const latest = releaseHistory(base, packageVersion(release.packages))
  if (latest.target !== target || latest.previousCommit !== release.previousCommit) {
    throw new Error('Release history changed during preparation. Start again from main.')
  }

  checkClean()
  git('switch', '-c', branch, target)
  const paths = writeFiles(plan, version)

  if (plan.notes) console.log(`Review ${plan.notes} and remove authoring comments and unused sections before merging.`)
  if (options.local) {
    console.log(`Prepared ${branch}. Review and commit the changes when ready.`)
    return
  }

  const title = `Release v${version}`
  git('add', '--', ...paths)
  git('commit', '-S', '-m', title, '--', ...paths)
  git('push', '--set-upstream', 'origin', branch)
  console.log(openPullRequest(release, branch, title, summary, plan.notes))
}
