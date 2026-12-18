import { gh, git } from './commands.ts'

/** An empty collection is one empty page. Never interpret a failed lookup as permission to create a release. */
export function githubList<T>(endpoint: string): T[] {
  const pages: T[][] = JSON.parse(gh('api', `${endpoint}?per_page=100`, '--paginate', '--slurp'))
  if (!Array.isArray(pages) || !pages.length || !pages.every(Array.isArray)) {
    throw new Error(`Invalid GitHub response for ${endpoint}.`)
  }

  return pages.flat()
}

/** Resolve both lightweight and annotated tags without relying on the checkout's local refs. */
export function tagCommit(repo: string, tag: string): string | undefined {
  const ref = `refs/tags/${tag}`
  const refs = git('ls-remote', `https://github.com/${repo}.git`, ref, `${ref}^{}`)
  if (!refs) return undefined

  let commit: string | undefined
  for (const line of refs.split('\n')) {
    const [sha, name] = line.split('\t')
    if (!sha || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`Invalid Git ref for ${tag}.`)
    if (name === `${ref}^{}`) return sha
    if (name === ref) commit = sha
  }
  if (!commit) throw new Error(`Could not resolve ${tag}.`)

  return commit
}

/** Only create missing objects. Retries must never move tags or overwrite a maintainer's draft. */
export function ensureDraft(repo: string, version: string, sha: string, body: string): void {
  const tag = `v${version}`
  const commit = tagCommit(repo, tag)
  if (commit && commit !== sha) throw new Error(`${tag} already points at ${commit}, expected ${sha}.`)

  // The release-by-tag API only returns published releases. The full list also includes drafts for writers.
  const endpoint = `repos/${repo}/releases`
  const releases = githubList<{ tag_name: string; target_commitish?: string }>(endpoint)
  if (releases.some((release) => typeof release.tag_name !== 'string')) throw new Error('Invalid GitHub release data.')

  const existing = releases.filter((release) => release.tag_name === tag)
  if (existing.length > 1) throw new Error(`Multiple GitHub releases exist for ${tag}.`)
  if (existing.length) {
    if (!commit) throw new Error(`GitHub release ${tag} exists without a corresponding tag.`)
    const target = existing[0]?.target_commitish
    if (target && /^[a-f0-9]{40}$/.test(target) && target !== sha) {
      throw new Error(`GitHub release ${tag} targets a different commit: ${target}.`)
    }
    return
  }

  if (!commit) {
    gh('api', `repos/${repo}/git/refs`, '--method', 'POST', '-f', `ref=refs/tags/${tag}`, '-f', `sha=${sha}`)
  }

  gh(
    'api',
    endpoint,
    '--method',
    'POST',
    '-f',
    `tag_name=${tag}`,
    '-f',
    `target_commitish=${sha}`,
    '-f',
    `name=Redux Waypoint ${version}`,
    '-f',
    `body=${body}`,
    '-F',
    'draft=true',
    '-F',
    'prerelease=false',
  )
}

if (import.meta.main) {
  const { GITHUB_REPOSITORY, GITHUB_SHA, RELEASE_VERSION, RELEASE_BODY } = process.env
  if (
    !GITHUB_REPOSITORY ||
    !GITHUB_SHA ||
    !RELEASE_VERSION ||
    !RELEASE_BODY ||
    process.env.GITHUB_EVENT_NAME !== 'push'
  ) {
    throw new Error('Expected a validated release push.')
  }
  const body = JSON.parse(RELEASE_BODY)
  if (typeof body !== 'string' || !body.trim()) throw new Error('Missing release body.')
  ensureDraft(GITHUB_REPOSITORY, RELEASE_VERSION, GITHUB_SHA, body)
}
