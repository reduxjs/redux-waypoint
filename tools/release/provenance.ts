import type { Bundle } from 'sigstore'

import type { Artifact } from './packages.ts'

import { deepStrictEqual, partialDeepStrictEqual } from 'node:assert/strict'
import { verify } from 'sigstore'

const provenanceType = 'https://slsa.dev/provenance/v1'
const workflow = '.github/workflows/publish.yml'

type PackageIdentity = Pick<Artifact, 'name' | 'version' | 'integrity'>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** npm also returns its own publish attestation. Only SLSA provenance identifies the build. */
function provenanceBundle(response: unknown) {
  const entries: unknown[] = isRecord(response) && Array.isArray(response.attestations) ? response.attestations : []
  const matches = entries.filter(isRecord).filter((entry) => entry.predicateType === provenanceType)
  const bundle = matches[0]?.bundle
  if (matches.length !== 1 || !isRecord(bundle)) throw new Error('Expected one SLSA provenance bundle from npm.')

  const envelope = bundle.dsseEnvelope
  if (
    !isRecord(envelope) ||
    envelope.payloadType !== 'application/vnd.in-toto+json' ||
    typeof envelope.payload !== 'string' ||
    'messageSignature' in bundle
  ) {
    throw new Error('Expected a signed in-toto statement in the npm provenance bundle.')
  }

  // Sigstore deserializes and validates the rest of the untrusted bundle during verification.
  return { bundle: bundle as Bundle, payload: envelope.payload }
}

/** npm signs a package URL and a hex digest. The registry integrity uses base64 for the same digest. */
function expectedSubject(artifact: PackageIdentity) {
  const name = `pkg:npm/${artifact.name.replace(/^@/, '%40')}@${artifact.version}`
  const digest = Buffer.from(artifact.integrity.slice('sha512-'.length), 'base64')
  if (digest.length !== 64 || artifact.integrity !== `sha512-${digest.toString('base64')}`) {
    throw new Error(`Invalid tarball integrity for ${artifact.name}.`)
  }

  return { name, digest: { sha512: digest.toString('hex') } }
}

/** Check both the certified GitHub identity and the signed claims about the exact packaged bytes. */
export async function verifyProvenance(
  attestations: unknown,
  artifact: PackageIdentity,
  repo: string,
  sha: string,
): Promise<void> {
  const { bundle, payload } = provenanceBundle(attestations)
  const repository = `https://github.com/${repo}`
  const ref = `refs/tags/v${artifact.version}`
  const identity = `${repository}/${workflow}@${ref}`

  const signer = await verify(bundle, {
    certificateIssuer: 'https://token.actions.githubusercontent.com',
    // Fulcio binds these GitHub OIDC claims independently of what the workflow writes into its statement.
    certificateOIDs: {
      '1.3.6.1.4.1.57264.1.11': 'github-hosted',
      '1.3.6.1.4.1.57264.1.12': repository,
      '1.3.6.1.4.1.57264.1.13': sha,
      '1.3.6.1.4.1.57264.1.14': ref,
      '1.3.6.1.4.1.57264.1.20': 'release',
    },
  })

  // Compare the verified identity literally. Sigstore's certificateIdentityURI option accepts a regex.
  if (signer.identity?.subjectAlternativeName !== identity) throw new Error(`Expected a signature from ${identity}.`)

  const statement: unknown = JSON.parse(Buffer.from(payload, 'base64').toString('utf8'))
  if (!isRecord(statement) || !isRecord(statement.predicate) || !isRecord(statement.predicate.buildDefinition)) {
    throw new Error('Missing SLSA build definition.')
  }

  // Require exactly one package and one source. The workflow also records run-specific metadata.
  const subject = expectedSubject(artifact)
  deepStrictEqual(statement.subject, [subject], `Unexpected provenance subject for ${subject.name}.`)
  const source = { uri: `git+${repository}@${ref}`, digest: { gitCommit: sha } }
  deepStrictEqual(
    statement.predicate.buildDefinition.resolvedDependencies,
    [source],
    `Expected provenance from ${repo}@${sha}.`,
  )

  partialDeepStrictEqual(
    statement,
    {
      _type: 'https://in-toto.io/Statement/v1',
      predicateType: provenanceType,
      predicate: {
        buildDefinition: {
          buildType: 'https://slsa-framework.github.io/github-actions-buildtypes/workflow/v1',
          externalParameters: { workflow: { path: workflow, ref, repository } },
          internalParameters: { github: { event_name: 'release' } },
        },
        runDetails: { builder: { id: 'https://github.com/actions/runner/github-hosted' } },
      },
    },
    `Expected provenance from ${identity}.`,
  )
}
