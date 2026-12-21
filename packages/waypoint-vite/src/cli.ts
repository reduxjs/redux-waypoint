#!/usr/bin/env node
import { typegen } from './typegen'

const [command, option, ...extra] = process.argv.slice(2)

try {
  if (command !== 'typegen' || (option !== undefined && option !== '--check') || extra.length) {
    throw new Error('Usage: waypoint typegen [--check]')
  }

  await typegen(option === '--check' ? 'check' : 'write')
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
