#!/usr/bin/env node
import { cancel, intro, outro } from '@clack/prompts'

import pkg from '../package.json' with { type: 'json' }
import { initializeGit, installDependencies, nextSteps, packageManager } from './commands'
import { help, parseOptions, projectOptions } from './options'
import { writeProject } from './project'

async function main() {
  const options = parseOptions(process.argv.slice(2))
  if (options.help) return console.log(help)
  if (options.version) return console.log(pkg.version)

  intro('🧭 Redux Waypoint')
  const project = await projectOptions(options, process.stdin.isTTY && process.stdout.isTTY)
  if (!project) return cancel('Project creation cancelled.')

  const { root, name, template, directory, git, install } = project
  const manager = packageManager(process.env)
  writeProject(root, name, template)
  if (git) initializeGit(root)

  const installed = install && installDependencies(root, manager)
  if (install && !installed) process.exitCode = 1
  else outro('Your Waypoint app is ready!')

  console.log(`  ${nextSteps(directory, manager, installed)}\n`)
}

try {
  await main()
} catch (error) {
  cancel(error instanceof Error ? error.message : String(error), { output: process.stderr })
  process.exitCode = 1
}
