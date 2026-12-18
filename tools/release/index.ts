import { createInterface } from 'node:readline/promises'
import { parseArgs } from 'node:util'

import { collectChanges } from './changes.ts'
import { prepare } from './prepare.ts'
import { checkClean, releaseHistory, repository } from './repository.ts'
import { nextVersion, packageVersion, readPackages } from './versions.ts'

async function prompt(current: string, previous: string | undefined, count: number) {
  console.log(`Current version: ${current}`)
  console.log(`Previous tag: ${previous ? 'v' + previous : 'none'}`)
  console.log(`Changes since previous tag: ${previous ? count : 'initial release'}`)
  if (previous) {
    for (const increment of ['patch', 'minor', 'major']) {
      console.log(`  ${increment}  ${nextVersion(current, increment)}`)
    }
  } else {
    console.log('The initial public release is 0.9.0. Version increments are available after that release.')
  }

  const input = createInterface({ input: process.stdin, output: process.stdout })
  try {
    const question = previous ? 'Choose an increment or enter X.Y.Z [patch]: ' : 'Enter the initial version [0.9.0]: '
    const answer = await input.question(question)
    return answer.trim() || (previous ? 'patch' : '0.9.0')
  } finally {
    input.close()
  }
}

export async function main(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { 'dry-run': { type: 'boolean' }, local: { type: 'boolean' }, notes: { type: 'boolean' } },
  })
  const [selection] = positionals
  if (positionals.length > 1 || (!selection && !process.stdin.isTTY)) {
    throw new Error('Usage: pnpm release <patch|minor|major|X.Y.Z> [--dry-run] [--local] [--notes]')
  }

  const dryRun = !!values['dry-run']
  if (!dryRun) checkClean()

  const packages = readPackages()
  const current = packageVersion(packages)
  const requested = selection === undefined ? undefined : nextVersion(current, selection)

  const { base, origin } = repository()
  const history = releaseHistory(base, current, dryRun)
  const changes = history.previousCommit ? collectChanges(base, history.previousCommit, history.target) : []

  const version = requested ?? nextVersion(current, await prompt(current, history.previous, changes.length))
  if (!history.previous && version !== '0.9.0') {
    throw new Error('Use pnpm release 0.9.0 for the initial public release.')
  }

  prepare(
    { base, origin, ...history, packages, changes, version },
    { dryRun, local: !!values.local, notes: !!values.notes },
  )
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
