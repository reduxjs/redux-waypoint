import { beforeEach, expect, test, vi } from 'vitest'

import { verifyProvenance } from '../provenance'

const verify = vi.hoisted(() => vi.fn())
vi.mock('sigstore', () => ({ verify }))

const repo = 'reduxjs/redux-waypoint'
const sha = 'a'.repeat(40)
const digest = Buffer.alloc(64, 123)
const artifact = { name: '@reduxjs/waypoint', version: '0.9.0', integrity: 'sha512-' + digest.toString('base64') }
const repository = `https://github.com/${repo}`
const ref = 'refs/tags/v0.9.0'
const workflow = { repository, ref, path: '.github/workflows/publish.yml' }
const identity = `${repository}/${workflow.path}@${ref}`

// npm sends a registry-signed publication record alongside the build's own SLSA attestation.
const publication = { predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1' }
const subject = { name: 'pkg:npm/%40reduxjs/waypoint@0.9.0', digest: { sha512: digest.toString('hex') } }
const source = { uri: `git+${repository}@${ref}`, digest: { gitCommit: sha } }
const buildDefinition = {
  buildType: 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
  externalParameters: { workflow },
  internalParameters: { github: { event_name: 'release', repository_id: '123' } },
  resolvedDependencies: [source],
}
const statement = {
  _type: 'https://in-toto.io/Statement/v1',
  predicateType: 'https://slsa.dev/provenance/v1',
  subject: [subject],
  predicate: {
    buildDefinition,
    runDetails: { builder: { id: 'https://github.com/actions/runner/github-hosted' } },
  },
}

function attestation(value: unknown = statement) {
  const payload = Buffer.from(JSON.stringify(value)).toString('base64')
  const dsseEnvelope = { payloadType: 'application/vnd.in-toto+json', payload }
  return { predicateType: statement.predicateType, bundle: { dsseEnvelope } }
}

function check(value: unknown) {
  return verifyProvenance({ attestations: [publication, attestation(value)] }, artifact, repo, sha)
}

beforeEach(() => {
  verify.mockReset().mockResolvedValue({ identity: { subjectAlternativeName: identity } })
})

test('asks Sigstore to verify the SLSA bundle and the GitHub OIDC claims behind the release', async () => {
  const provenance = attestation()
  await verifyProvenance({ attestations: [publication, provenance] }, artifact, repo, sha)

  expect(verify).toHaveBeenCalledExactlyOnceWith(provenance.bundle, {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    certificateOIDs: {
      '1.3.6.1.4.1.57264.1.11': 'github-hosted',
      '1.3.6.1.4.1.57264.1.12': repository,
      '1.3.6.1.4.1.57264.1.13': sha,
      '1.3.6.1.4.1.57264.1.14': ref,
      '1.3.6.1.4.1.57264.1.20': 'release',
    },
  })
})

test('never accepts a plausible statement if signature or certificate verification fails', async () => {
  verify.mockRejectedValueOnce(new Error('signature verification failed'))
  await expect(check(statement)).rejects.toThrow('signature verification failed')

  verify.mockResolvedValueOnce({ identity: { subjectAlternativeName: identity + '-rc' } })
  await expect(check(statement)).rejects.toThrow('Expected a signature')
})

test('rejects missing, ambiguous or malformed npm attestations', async () => {
  const provenance = attestation()
  for (const attestations of [
    [],
    [publication],
    [attestation(), attestation()],
    [{ predicateType: statement.predicateType, bundle: {} }],
    [{ ...provenance, bundle: { ...provenance.bundle, messageSignature: {} } }],
  ]) {
    await expect(verifyProvenance({ attestations }, artifact, repo, sha)).rejects.toThrow()
  }
  expect(verify).not.toHaveBeenCalled()
})

test('rejects a different package, version or tarball and ambiguous subjects', async () => {
  const malformed = { ...artifact, integrity: artifact.integrity.replace('sha512', 'sha256') }
  await expect(verifyProvenance({ attestations: [attestation()] }, malformed, repo, sha)).rejects.toThrow('integrity')

  for (const subjects of [
    [{ ...subject, name: 'pkg:npm/%40reduxjs/waypoint-vite@0.9.0' }],
    [{ ...subject, name: 'pkg:npm/%40reduxjs/waypoint@0.9.1' }],
    [{ ...subject, digest: { sha512: '0'.repeat(128) } }],
    [subject, subject],
  ]) {
    await expect(check({ ...statement, subject: subjects })).rejects.toThrow('subject')
  }
})

test('checks the signed statement type, workflow, tag, trigger and source commit', async () => {
  await expect(check({ ...statement, predicateType: publication.predicateType })).rejects.toThrow('provenance')

  for (const override of [
    { externalParameters: { workflow: { ...workflow, path: '.github/workflows/test.yml' } } },
    { externalParameters: { workflow: { ...workflow, repository: 'https://github.com/fork/waypoint' } } },
    { externalParameters: { workflow: { ...workflow, ref: 'refs/heads/main' } } },
    { internalParameters: { github: { event_name: 'workflow_dispatch' } } },
    { resolvedDependencies: [{ ...source, digest: { gitCommit: 'b'.repeat(40) } }] },
    { resolvedDependencies: [{ ...source, uri: 'git+https://github.com/fork/waypoint@refs/tags/v0.9.0' }] },
  ]) {
    const predicate = { ...statement.predicate, buildDefinition: { ...buildDefinition, ...override } }
    await expect(check({ ...statement, predicate })).rejects.toThrow('provenance')
  }
})
