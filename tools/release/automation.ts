import { appendFileSync, readFileSync } from 'node:fs'

import { gh, git } from './commands.ts'
import { tagCommit } from './draft.ts'
import { findRelease, releaseParent, validateRelease } from './github.ts'
import { publishingRepository } from './packages.ts'
import { isStableVersion } from './versions.ts'

interface ReleaseEvent {
  action: string
  release: { id: number; tag_name: string }
  sender: { type: string }
}

export function releaseVersion(tag: string) {
  const version = tag.slice(1)
  if (!tag.startsWith('v') || !isStableVersion(version)) throw new Error(`Invalid release tag: ${tag}`)
  return version
}

/** A tag alone does not authorize publishing, even when it points into main's history. */
export function authorizeRelease(repo: string, tag: string, sha: string, event?: ReleaseEvent) {
  const version = releaseVersion(tag)
  if (repo !== publishingRepository)
    throw new Error(`Only ${publishingRepository} can publish these packages. Got ${repo}.`)
  if (version === '0.0.0') throw new Error('Cannot publish the placeholder version.')

  const project = JSON.parse(gh('api', `repos/${repo}`))
  if (project.full_name !== repo || project.fork !== false || project.visibility !== 'public') {
    throw new Error(`Expected the public upstream repository ${repo}.`)
  }

  if (tagCommit(repo, tag) !== sha || git('rev-parse', 'HEAD') !== sha) {
    throw new Error(`Checkout, release commit and tag ${tag} must agree.`)
  }
  if (git('merge-base', sha, 'refs/remotes/origin/main') !== sha) {
    throw new Error(`${tag} is outside main's history.`)
  }

  const release = JSON.parse(gh('api', `repos/${repo}/releases/tags/${tag}`))
  if (release.tag_name !== tag || release.draft !== false || release.prerelease !== false || !release.published_at) {
    throw new Error(`Expected a published, stable GitHub Release for ${tag}.`)
  }
  if (
    event &&
    (event.action !== 'published' ||
      event.sender.type !== 'User' ||
      event.release.id !== release.id ||
      event.release.tag_name !== tag)
  ) {
    throw new Error('Expected a maintainer to publish this GitHub Release.')
  }

  const before = releaseParent(repo, sha, version)
  validateRelease(version, before, sha)
  return version
}

function run() {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_SHA: sha,
    GITHUB_EVENT_NAME: name,
    GITHUB_EVENT_PATH: path,
    GITHUB_OUTPUT: output,
  } = process.env
  if (!repo || !sha || !path || !output) throw new Error('Expected a GitHub Actions event.')
  const event = JSON.parse(readFileSync(path, 'utf8'))

  if (name === 'push' && event.ref === 'refs/heads/main' && event.after === sha) {
    const version = findRelease(repo, sha)
    if (!version) return
    const body = validateRelease(version, event.before, sha)
    // Encode the Markdown as one line so content cannot introduce new step outputs.
    appendFileSync(output, `version=${version}\nbody=${JSON.stringify(body)}\n`)
    return
  }

  const verify = name === 'workflow_dispatch'
  if (!verify && name !== 'release') throw new Error('Expected a release or verification request.')
  const tag = verify ? event.inputs.tag : event.release.tag_name
  if (!verify && process.env.GITHUB_REF !== `refs/tags/${tag}`) throw new Error('Unexpected release ref.')

  const commit = verify ? git('rev-parse', 'HEAD') : sha
  const version = authorizeRelease(repo, tag, commit, verify ? undefined : event)
  appendFileSync(output, `version=${version}\ncommit=${commit}\n`)
}

if (import.meta.main) run()
