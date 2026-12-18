import { appendFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'

import { inspectArtifacts } from './artifacts.ts'
import { verifyInstall } from './npm-cli.ts'
import { publishingRepository, tarballName } from './packages.ts'
import { checkRegistry } from './registry.ts'
import { report } from './summary.ts'
import { packageVersion, readPackages } from './versions.ts'

async function run() {
  const {
    GITHUB_REPOSITORY: repo,
    RELEASE_VERSION: version,
    RELEASE_SHA: sha,
    GITHUB_OUTPUT,
    RUNNER_TEMP,
  } = process.env
  if (process.argv[2] === '--dry-run') {
    for (const pkg of inspectArtifacts(publishingRepository, packageVersion(readPackages()))) report(pkg, 'Validated')
    return
  }
  if (!repo || !version || !sha || !GITHUB_OUTPUT || !RUNNER_TEMP) {
    throw new Error('Expected a validated GitHub Release.')
  }

  const packages = inspectArtifacts(repo, version)
  const missing = await checkRegistry(packages, sha, process.env.GITHUB_EVENT_NAME !== 'release')
  if (!missing.length) return verifyInstall(packages, RUNNER_TEMP)

  const directory = join(RUNNER_TEMP, 'tarballs')
  mkdirSync(directory)
  const uploads = missing.map((pkg) => {
    const file = tarballName(pkg)
    copyFileSync(pkg.path, join(directory, file))
    return { ...pkg, path: file }
  })

  appendFileSync(GITHUB_OUTPUT, `missing=${JSON.stringify(uploads)}\npackages=${JSON.stringify(packages)}\n`)
}

if (import.meta.main) await run()
