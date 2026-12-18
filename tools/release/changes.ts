import { gh, git } from './commands.ts'

/** A merged pull request or a direct commit on the way to the release target. */
export interface Change {
  title: string
  sha: string
  author?: string
  labels: string[]
  number?: number
  url: string
}

interface PullRequest {
  number: number
  title: string
  html_url: string
  user: { login: string } | null
  labels: { name: string }[]
  head: { ref: string }
  merged_at: string | null
  merge_commit_sha: string
}

const releaseTitle = /^Release v\d+\.\d+\.\d+(?: \(#\d+\))?$/i
const releaseBranch = /^release\/v\d+\.\d+\.\d+$/

/** GitHub can associate a commit with open PRs and merges outside this release. */
function pullRequests(repo: string, sha: string, range: Set<string>): PullRequest[] {
  const endpoint = `repos/${repo}/commits/${sha}/pulls?per_page=100`
  const pages: PullRequest[][] = JSON.parse(gh('api', endpoint, '--paginate', '--slurp'))
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) {
    throw new Error(`Invalid GitHub response for ${sha}.`)
  }

  return pages.flat().filter((pull) => {
    if (pull.merged_at === null) return false
    if (!pull.merged_at || !pull.merge_commit_sha || !pull.number || !pull.title || !pull.html_url) {
      throw new Error(`Incomplete pull request data for ${sha}.`)
    }

    return range.has(pull.merge_commit_sha)
  })
}

function skipPull(pull: PullRequest) {
  return (
    releaseTitle.test(pull.title) ||
    releaseBranch.test(pull.head.ref) ||
    pull.labels.some((label) => label.name.trim().toLowerCase() === 'skip-changelog')
  )
}

/** Walk the exact Git range, newest first, so a merge precedes the commits it introduced. */
export function collectChanges(repo: string, previous: string, target: string): Change[] {
  const log = git('log', '--topo-order', '--format=%H%x00%P%x00%s', `${previous}..${target}`)
  if (!log) return []

  const commits = log.split('\n').map((line) => {
    const [sha, parents, title] = line.split('\0')
    if (!sha || parents === undefined || title === undefined) throw new Error('Invalid Git log entry.')
    return { sha, title, merge: parents.includes(' ') }
  })
  const range = new Set(commits.map((commit) => commit.sha))
  const covered = new Set<string>()
  const seen = new Set<number>()
  const changes: Change[] = []

  for (const { sha, title, merge } of commits) {
    if (covered.has(sha)) continue

    const pulls = pullRequests(repo, sha, range)
    if (!pulls.length) {
      // For a manual merge, list the individual changes instead of the default merge message.
      if (title && !releaseTitle.test(title) && !(merge && title.startsWith('Merge '))) {
        changes.push({ sha, title, url: `https://github.com/${repo}/commit/${sha}`, labels: [] })
      }
      continue
    }

    // Even a skipped PR owns all changes brought in from its side of the merge.
    if (merge) {
      const introduced = git('rev-list', `${sha}^1..${sha}^2`)
      for (const commit of introduced.split('\n')) covered.add(commit)
    }

    for (const pull of pulls) {
      // A rebase can associate multiple successive commits with the same PR.
      if (seen.has(pull.number) || skipPull(pull)) continue
      seen.add(pull.number)

      changes.push({
        number: pull.number,
        title: pull.title,
        sha: pull.merge_commit_sha,
        url: pull.html_url,
        labels: pull.labels.map((label) => label.name),
        ...(pull.user && { author: pull.user.login }),
      })
    }
  }

  return changes
}
