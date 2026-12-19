import type { Artifact } from './packages.ts'

import { appendFileSync } from 'node:fs'

export function summary(message: string) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, message + '\n\n')
  console.log(message)
}

export function report(pkg: Artifact, status: string) {
  const url = `https://www.npmjs.com/package/${pkg.name}/v/${pkg.version}`
  summary(`**${status}** [${pkg.name}@${pkg.version}](${url}) \`${pkg.integrity}\``)
}
