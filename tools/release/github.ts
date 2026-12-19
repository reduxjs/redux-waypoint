import { releaseBody } from './body.ts'
import { git } from './commands.ts'
import { githubList } from './draft.ts'
import { notesPath } from './notes.ts'
import { isStableVersion, nextVersion, packageVersion, readPackages } from './versions.ts'

interface PullRequest {
  number: number
  title: string
  head: { ref: string }
  base: { ref: string }
  merged_at: string | null
  merge_commit_sha: string | null
}

function mergedPulls(repo: string, sha: string) {
  const pulls = githubList<PullRequest>(`repos/${repo}/commits/${sha}/pulls`)
  return pulls.filter((pull) => {
    if (pull.merged_at === null) return false
    if (!pull.merged_at || !pull.merge_commit_sha || !pull.number) {
      throw new Error(`Incomplete pull request data for ${sha}.`)
    }

    return pull.base.ref === 'main'
  })
}

function releasePull(repo: string, sha: string) {
  let release: { number: number; version: string } | undefined
  for (const pull of mergedPulls(repo, sha)) {
    if (pull.merge_commit_sha !== sha || !pull.head.ref.startsWith('release/v')) continue
    const candidate = pull.head.ref.slice('release/v'.length)
    if (!isStableVersion(candidate) || pull.title !== `Release v${candidate}`) {
      throw new Error(`Expected a matching release branch and title for ${pull.head.ref}.`)
    }
    if (release) throw new Error(`Multiple release pull requests match ${sha}.`)
    release = { number: pull.number, version: candidate }
  }

  return release
}

/** Match the actual merge result on main, including squashes and the last commit of a rebase. */
export function findRelease(repo: string, sha: string): string | undefined {
  return releasePull(repo, sha)?.version
}

/** Recover the push's original base when publishing, independently of the changelog's claimed coverage. */
export function releaseParent(repo: string, sha: string, version: string): string {
  const release = releasePull(repo, sha)
  if (release?.version !== version) throw new Error(`Expected a merged release PR for ${version} at ${sha}.`)

  let commit = sha
  while (true) {
    const [parent, second] = git('show', '--no-patch', '--format=%P', commit).split(' ')
    if (!parent) throw new Error(`Missing release history at ${commit}.`)
    if (second) return parent

    // A rebase can put several release PR commits directly on main. A squash puts only one there.
    const pulls = mergedPulls(repo, parent)
    if (!pulls.some((pull) => pull.number === release.number && pull.merge_commit_sha === sha)) return parent

    commit = parent
  }
}

/** Read the package versions from main before the entire PR landed, including a multi-commit rebase. */
function previousVersion(before: string) {
  const previous = readPackages().map((pkg) => {
    const path = pkg.path.replaceAll('\\', '/')
    const contents = git('show', `${before}:${path}`)
    const { name, version }: Record<string, unknown> = JSON.parse(contents)
    if (name !== pkg.name || !isStableVersion(version)) throw new Error(`Invalid previous package in ${path}.`)

    return { path, contents, name, version }
  })
  return packageVersion(previous)
}

/** Validate the committed release files before either creating a tag or publishing packages. */
export function validateRelease(version: string, before: string, sha: string): string {
  if (!isStableVersion(version)) throw new Error('Expected a stable release version.')
  if (!/^[0-9a-f]{40}$/.test(sha) || git('rev-parse', 'HEAD') !== sha) {
    throw new Error(`Expected the release checkout at ${sha}.`)
  }
  if (!/^[0-9a-f]{40}$/.test(before) || before === sha || git('merge-base', before, sha) !== before) {
    throw new Error(`Expected main at ${before} to precede the release at ${sha}.`)
  }
  if (git('status', '--porcelain', '--', 'packages/*/package.json', 'CHANGELOG.md', notesPath(version))) {
    throw new Error('Release files must match the checked-out commit.')
  }

  const previous = previousVersion(before)
  nextVersion(previous, version)
  if (previous === '0.0.0' && version !== '0.9.0') throw new Error('Expected 0.9.0 for the first public release.')

  const body = releaseBody(version, before, previous)
  const title = `# Redux Waypoint ${version}`
  // GitHub already displays the release title. Preserve custom headings and the rest of the Markdown.
  return body.split(/\r?\n/, 1)[0] === title ? body.slice(title.length).replace(/^(?:\r?\n)+/, '') : body
}
