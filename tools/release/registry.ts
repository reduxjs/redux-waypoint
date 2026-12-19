import type { Artifact } from './packages.ts'

import { setTimeout as delay } from 'node:timers/promises'
import semver from 'semver'

import { verifyInstall } from './npm-cli.ts'
import { publishingRepository, tarballIntegrity } from './packages.ts'
import { verifyProvenance } from './provenance.ts'
import { report } from './summary.ts'
import { isStableVersion } from './versions.ts'

const registry = 'https://registry.npmjs.org'

class Propagating extends Error {}

async function request(url: string) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20_000) })
  if (response.status === 429 || response.status >= 500) {
    throw new Propagating(`Registry returned ${response.status} for ${url}.`)
  }
  if (!response.ok && response.status !== 404) {
    throw new Error(`Unexpected registry status ${response.status} for ${url}.`)
  }
  return response
}

interface Packument {
  name: string
  versions: Record<
    string,
    {
      name: string
      version: string
      dist: { integrity: string; tarball: string; attestations?: { url: string } }
    }
  >
  'dist-tags': { latest?: string }
}

/** Only a confirmed missing package or a valid version inventory can authorize a new upload. */
async function inventory(pkg: Artifact, verifyOnly: boolean) {
  const escaped = pkg.name.replace('/', '%2f')
  const response = await request(`${registry}/${escaped}`)
  if (response.status === 404) {
    const error = await response.json()
    if (!error || typeof error !== 'object' || !('error' in error) || error.error !== 'Not found') {
      throw new Error(`Unexpected 404 for ${pkg.name}.`)
    }
    if (verifyOnly) throw new Propagating(`Missing package ${pkg.name}.`)
    return
  }

  const record: Packument = JSON.parse(await response.text())
  const versions = record.versions
  if (
    record.name !== pkg.name ||
    !versions ||
    typeof versions !== 'object' ||
    Array.isArray(versions) ||
    !Object.keys(versions).length ||
    !record['dist-tags']
  ) {
    throw new Error(`Invalid registry response for ${pkg.name}.`)
  }

  const latest = record['dist-tags'].latest
  const placeholder = Object.keys(versions).every((v) => v === '0.0.0-stage')
  if (
    (!latest && !placeholder) ||
    (latest && !Object.hasOwn(versions, latest)) ||
    Object.entries(versions).some(
      ([v, entry]) => semver.valid(v) !== v || entry?.name !== pkg.name || entry.version !== v,
    )
  ) {
    throw new Error(`Invalid registry inventory or latest tag for ${pkg.name}.`)
  }
  const highest = Object.keys(versions).filter(isStableVersion).sort(semver.rcompare)[0]
  if (!Object.hasOwn(versions, pkg.version)) {
    if (verifyOnly) throw new Propagating(`Missing ${pkg.name}@${pkg.version}.`)
    if ((latest && semver.gt(latest, pkg.version)) || (highest && semver.gt(highest, pkg.version))) {
      throw new Error(`Refusing to move latest backwards for ${pkg.name} to ${pkg.version}.`)
    }
    if (pkg.version === '0.9.0' && Object.keys(versions).some((version) => version !== '0.0.0-stage')) {
      throw new Error(`Unexpected existing package ${pkg.name}. Check its ownership before staging.`)
    }
    return
  }

  const published = versions[pkg.version]
  if (
    published?.name !== pkg.name ||
    published.version !== pkg.version ||
    published.dist?.integrity !== pkg.integrity
  ) {
    throw new Error(`Published identity or integrity mismatch for ${pkg.name}@${pkg.version}.`)
  }
  // An old release can be verified again after a newer release becomes latest.
  if (!highest || latest !== highest) {
    throw new Propagating(`Expected latest for ${pkg.name} to be ${highest}, got ${latest}.`)
  }
  return published.dist
}

async function check(pkg: Artifact, sha: string, verifyOnly: boolean) {
  const dist = await inventory(pkg, verifyOnly)
  if (!dist) return false

  const { tarball, attestations } = dist
  if (new URL(tarball).origin !== registry) throw new Error(`Unexpected tarball URL for ${pkg.name}.`)
  const archive = await request(tarball)
  if (!archive.ok) throw new Propagating(`Tarball unavailable for ${pkg.name}.`)
  const integrity = tarballIntegrity(new Uint8Array(await archive.arrayBuffer()))
  if (integrity !== pkg.integrity) throw new Error(`Downloaded tarball mismatch for ${pkg.name}.`)

  const url = `${registry}/-/npm/v1/attestations/${pkg.name.replace('/', '%2f')}@${pkg.version}`
  if (!attestations) throw new Propagating(`No provenance for ${pkg.name}.`)
  if (attestations.url !== url) throw new Error(`Unexpected attestation URL for ${pkg.name}.`)
  const proof = await request(url)
  if (!proof.ok) throw new Propagating(`Provenance unavailable for ${pkg.name}.`)
  await verifyProvenance(await proof.json(), pkg, publishingRepository, sha)
  return true
}

/** Retry reads only. Never retry a mutation whose outcome is unknown. */
export async function checkRegistry(packages: Artifact[], sha: string, verifyOnly: boolean) {
  const missing: Artifact[] = []
  for (const pkg of packages) {
    for (const wait of [0, 2000, 5000, 10000, 20000]) {
      if (wait) await delay(wait)
      try {
        const verified = await check(pkg, sha, verifyOnly)
        if (!verified) missing.push(pkg)
        report(pkg, verified ? (verifyOnly ? 'Verified' : 'Skipped (already verified)') : 'Ready')
        break
      } catch (error) {
        if (error instanceof Propagating && wait < 20000) continue
        report(pkg, 'Failed registry check')
        throw error
      }
    }
  }
  return missing
}

if (import.meta.main) {
  const { RELEASE_PACKAGES, GITHUB_SHA, RUNNER_TEMP } = process.env
  if (!RELEASE_PACKAGES || !GITHUB_SHA || !RUNNER_TEMP) throw new Error('Missing expected release packages.')
  const packages: Artifact[] = JSON.parse(RELEASE_PACKAGES)
  await checkRegistry(packages, GITHUB_SHA, true)
  await verifyInstall(packages, RUNNER_TEMP)
}
