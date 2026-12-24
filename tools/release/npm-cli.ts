import type { Artifact } from './packages.ts'

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { tagCommit } from './draft.ts'
import { publishingRepository } from './packages.ts'
import { summary } from './summary.ts'

// npm ships its runtime dependencies in its tarball. Pin those bytes without installing the workspace in an OIDC job.
const version = '12.2.3'
const digest = 'ovmNRRe76Jvcp1E6iOePQ6H9Zr4XMOrqgfaeGNhtRvP3XSl2Lo/a9C1N5/jRlLLrsqCem/omgGdZHpZ5a6yn1Q=='

async function downloadNpm(temp: string) {
  const directory = join(temp, 'npm-cli')
  const response = await fetch(`https://registry.npmjs.org/npm/-/npm-${version}.tgz`, { redirect: 'error' })
  if (!response.ok) throw new Error(`Failed to fetch npm ${version} (${response.status}).`)

  const archive = Buffer.from(await response.arrayBuffer())
  if (createHash('sha512').update(archive).digest('base64') !== digest) throw new Error('Invalid npm CLI integrity.')

  mkdirSync(directory)
  execFileSync('tar', ['-xzf', '-', '--strip-components=1', '-C', directory], { input: archive })
  return join(directory, 'bin/npm-cli.js')
}

/** Check the public consumer's dependency resolution in a clean, unprivileged job. */
export async function verifyInstall(packages: Artifact[], temp: string) {
  const cli = await downloadNpm(temp)
  const cwd = mkdtempSync(join(temp, 'consumer-'))
  const dependencies = Object.fromEntries(packages.map((pkg) => [pkg.name, pkg.version]))
  writeFileSync(join(cwd, 'package.json'), JSON.stringify({ private: true, dependencies }))

  execFileSync(
    process.execPath,
    [cli, 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'],
    {
      cwd,
      stdio: 'inherit',
      env: { PATH: process.env.PATH, HOME: cwd, NPM_CONFIG_UPDATE_NOTIFIER: 'false' },
    },
  )
  const lock = JSON.parse(readFileSync(join(cwd, 'package-lock.json'), 'utf8'))
  for (const pkg of packages) {
    const installed = lock.packages[`node_modules/${pkg.name}`]
    if (installed?.version !== pkg.version || installed.integrity !== pkg.integrity) {
      throw new Error(`Unexpected install for ${pkg.name}@${pkg.version}.`)
    }
  }
  summary(`Verified a clean installation of all ${packages.length} packages from the public npm registry.`)
}

/** Re-running only a failed upload would reuse the previous attempt's list of missing packages. */
export function checkUpload(env: NodeJS.ProcessEnv) {
  if (!env.BUILD_ATTEMPT || env.BUILD_ATTEMPT !== env.GITHUB_RUN_ATTEMPT) {
    throw new Error('Registry checks are from an earlier attempt. Choose Re-run all jobs before publishing.')
  }
  if (
    !env.GITHUB_REF_NAME ||
    !env.GITHUB_SHA ||
    tagCommit(publishingRepository, env.GITHUB_REF_NAME) !== env.GITHUB_SHA
  ) {
    throw new Error('The release tag no longer points at the validated commit.')
  }
}

if (import.meta.main) {
  if (!process.env.RUNNER_TEMP) throw new Error('Expected a GitHub-hosted runner.')
  checkUpload(process.env)
  await downloadNpm(process.env.RUNNER_TEMP)
}
