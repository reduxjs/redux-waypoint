import { execFileSync } from 'node:child_process'

function run(command: string, args: string[]) {
  return execFileSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0' },
  }).trimEnd()
}

export function git(...args: string[]) {
  return run('git', args)
}

export function gh(...args: string[]) {
  return run('gh', args)
}

/** The lockfile records workspace links, so synchronized version changes need no resolution updates. */
export function checkLockfile() {
  run(process.env.npm_execpath ?? 'pnpm', ['install', '--lockfile-only', '--frozen-lockfile', '--ignore-scripts'])
}
