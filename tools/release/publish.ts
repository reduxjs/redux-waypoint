import type { Artifact } from './packages.ts'

import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

import { packageNames, publishingRepository, tarballIntegrity, tarballName } from './packages.ts'
import { report, summary } from './summary.ts'

type Npm = (...args: string[]) => string

function checkBytes(pkg: Artifact, path: string) {
  const integrity = tarballIntegrity(readFileSync(path))
  if (integrity !== pkg.integrity) throw new Error(`Unexpected tarball integrity for ${pkg.name}.`)
}

/** A pending stage isn't installable. Check its actual contents before reusing it on a bootstrap retry. */
function pendingStages(packages: Artifact[], npm: Npm, directory: string) {
  const stages: { id: string; packageName: string; version: string; tag: string }[] = JSON.parse(
    npm('stage', 'list', '--json'),
  )
  if (!Array.isArray(stages) || stages.some((stage) => !stage.packageName)) {
    throw new Error('Unexpected npm stage list.')
  }

  const pending = new Set<string>()
  for (const stage of stages) {
    const pkg = packages.find((item) => item.name === stage.packageName)
    if (!pkg) continue
    if (
      stage.version !== pkg.version ||
      stage.tag !== 'latest' ||
      pending.has(pkg.name) ||
      !/^[\da-f-]{36}$/i.test(stage.id)
    ) {
      throw new Error(`Conflicting stage for ${pkg.name}. Review Staged Packages before retrying.`)
    }

    const file = npm('stage', 'download', stage.id)
    if (basename(file) !== file || !file.endsWith('.tgz')) throw new Error('Unexpected stage download.')
    checkBytes(pkg, join(directory, file))
    pending.add(pkg.name)
    report(pkg, 'Skipped (already staged, awaiting approval)')
  }
  return pending
}

export function sendPackages(packages: Artifact[], version: string, mode: string, directory: string, npm: Npm) {
  const bootstrap = version === '0.9.0'
  if (mode !== (bootstrap ? 'stage' : 'publish')) throw new Error('Unexpected publishing mode for this version.')
  if (!packages.length || readdirSync(directory).length !== packages.length) {
    throw new Error('Unexpected artifact contents.')
  }

  const names = new Set<string>()
  for (const pkg of packages) {
    if (
      pkg.version !== version ||
      names.has(pkg.name) ||
      !packageNames.has(pkg.name) ||
      pkg.path !== tarballName(pkg)
    ) {
      throw new Error('Unexpected package in release plan.')
    }
    names.add(pkg.name)
    checkBytes(pkg, join(directory, pkg.path))
  }

  const pending = bootstrap ? pendingStages(packages, npm, directory) : new Set<string>()
  for (const pkg of packages) {
    if (pending.has(pkg.name)) continue
    try {
      const args = ['publish', join(directory, pkg.path), '--access', 'public', '--provenance', '--ignore-scripts']
      if (bootstrap) args.unshift('stage')
      npm(...args)
      report(pkg, bootstrap ? 'Staged (awaiting approval)' : 'Published')
    } catch (error) {
      report(pkg, 'Upload failed or unconfirmed')
      throw error
    }
  }
}

function run() {
  const { GITHUB_REPOSITORY, GITHUB_EVENT_NAME, GITHUB_REF, RUNNER_TEMP, RELEASE_VERSION, MISSING_PACKAGES } =
    process.env
  if (
    !RUNNER_TEMP ||
    !MISSING_PACKAGES ||
    !RELEASE_VERSION ||
    GITHUB_REPOSITORY !== publishingRepository ||
    GITHUB_EVENT_NAME !== 'release' ||
    GITHUB_REF !== `refs/tags/v${RELEASE_VERSION}` ||
    !process.env.ACTIONS_ID_TOKEN_REQUEST_URL
  ) {
    throw new Error('Expected a validated release on a GitHub-hosted runner with OIDC.')
  }

  const directory = join(RUNNER_TEMP, 'tarballs')
  const config = join(RUNNER_TEMP, 'publish.npmrc')
  const mode = process.argv[2]
  if (mode === 'stage' && RELEASE_VERSION === '0.9.0') {
    if (!process.env.NPM_BOOTSTRAP_TOKEN) throw new Error('Missing bootstrap credential for the initial release.')
    writeFileSync(config, '//registry.npmjs.org/:_authToken=${NPM_BOOTSTRAP_TOKEN}\n')
    summary(
      '### Initial publication\n\nReview the staged tarballs in npm Staged Packages. Approve matching versions with 2FA, then run verification for v0.9.0. Staged versions are not yet public.',
    )
  } else {
    if (mode !== 'publish' || process.env.NPM_BOOTSTRAP_TOKEN) throw new Error('Expected tokenless publishing.')
    writeFileSync(config, '')
  }

  const cli = join(RUNNER_TEMP, 'npm-cli/bin/npm-cli.js')
  function npm(...args: string[]) {
    return execFileSync(process.execPath, [cli, ...args], {
      cwd: directory,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'inherit'],
      env: {
        ...process.env,
        NPM_CONFIG_USERCONFIG: config,
        NPM_CONFIG_UPDATE_NOTIFIER: 'false',
        // A lost PUT response may mean npm already published the version.
        NPM_CONFIG_FETCH_RETRIES: '0',
      },
    }).trim()
  }

  sendPackages(JSON.parse(MISSING_PACKAGES), RELEASE_VERSION, mode, directory, npm)
}

if (import.meta.main) {
  try {
    run()
  } catch (error) {
    summary(
      '**Publication stopped.** Check npm for published versions and pending stages. Resolve any conflicts and use Re-run all jobs to refresh registry checks.',
    )
    throw error
  }
}
