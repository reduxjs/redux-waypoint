import semver from 'semver'

import { gh, git } from './commands.ts'
import { isStableVersion } from './versions.ts'

interface Remote {
  nameWithOwner: string
  parent: { owner: { login: string }; name: string } | null
}

function remote(url: string): Remote {
  return JSON.parse(gh('repo', 'view', url, '--json', 'nameWithOwner,parent'))
}

/** Ask GitHub for the current names even if a local remote still uses the pre-transfer URL. */
export function repository() {
  const origin = remote(git('remote', 'get-url', '--push', 'origin'))
  let base = origin.nameWithOwner
  if (git('remote').split('\n').includes('upstream')) {
    base = remote(git('remote', 'get-url', 'upstream')).nameWithOwner
  } else if (origin.parent) {
    base = `${origin.parent.owner.login}/${origin.parent.name}`
  }

  return { base, origin: origin.nameWithOwner }
}

export function checkClean() {
  if (git('status', '--porcelain', '--untracked-files=normal')) {
    throw new Error('Commit or stash local changes before preparing a release.')
  }
}

/** Check against the live upstream refs without fetching into the user's checkout, even during a preview. */
export function upstreamHistory(repo: string) {
  const refs = git('ls-remote', `https://github.com/${repo}.git`, 'refs/heads/main', 'refs/tags/v*')
  const tags = new Map<string, string>()
  let target: string | undefined
  for (const line of refs.split('\n')) {
    const [sha, ref] = line.split('\t')
    if (!sha || !ref) throw new Error(`Could not read release history for ${repo}.`)
    if (ref === 'refs/heads/main') target = sha
    else tags.set(ref.slice('refs/tags/v'.length), sha)
  }

  if (!target) throw new Error(`Could not find main in ${repo}.`)

  const previous = [...tags.keys()].filter(isStableVersion).sort(semver.rcompare)[0]
  if (!previous) return { target }

  // Annotated tags advertise both the tag object and its peeled commit.
  const previousCommit = tags.get(previous + '^{}') ?? tags.get(previous)
  if (
    !previousCommit ||
    git('rev-parse', '--is-shallow-repository') === 'true' ||
    git('merge-base', previousCommit, target) !== previousCommit
  ) {
    throw new Error(`Expected v${previous} in the history of main. Check the tag and fetch the full history.`)
  }
  return { target, previous, previousCommit }
}

export function releaseHistory(repo: string, current: string, dryRun = false) {
  const history = upstreamHistory(repo)
  // A worktree can start at main's commit even if another worktree has main checked out.
  if (!dryRun && git('rev-parse', 'HEAD') !== history.target) {
    throw new Error(`Start at the latest commit on ${repo}'s main branch.`)
  }

  const { previous } = history
  if ((previous ?? '0.0.0') !== current) {
    throw new Error(
      `Packages are at ${current}, but the latest upstream release tag is ${previous ? 'v' + previous : 'missing'}.`,
    )
  }
  return history
}

export function releaseDestination(base: string, origin: string, branch: string, version: string) {
  if (git('tag', '--list', 'v' + version)) throw new Error(`Local tag v${version} already exists.`)

  const existing = gh('pr', 'list', '--repo', base, '--head', branch, '--json', 'url', '--jq', '.[].url')
  if (existing) throw new Error(`Continue the existing release PR at ${existing}.`)

  const remote = `https://github.com/${origin}.git`
  const ref = git('ls-remote', '--heads', remote, `refs/heads/${branch}`)
  return ref ? ref.split('\t')[0] : undefined
}

export function checkAvailable(base: string, origin: string, branch: string, version: string) {
  if (releaseDestination(base, origin, branch, version) || git('branch', '--list', branch)) {
    throw new Error(`${branch} already exists. Check out that branch to resume the release.`)
  }
}
