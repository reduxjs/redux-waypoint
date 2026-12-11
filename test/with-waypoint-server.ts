import type { ChildProcess } from 'node:child_process'
import type { Readable } from 'node:stream'

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'

import { expectedErrorsKey } from './fixture-server-errors.ts'

/** Consume the CLI's readiness line and keep showing any other output from the application. */
function listeningUrl(stdout: Readable): Promise<string> {
  const lines = createInterface({ input: stdout, crlfDelay: Infinity })

  return new Promise((resolve, reject) => {
    let ready = false

    lines.on('line', (line) => {
      const url = !ready && /^Listening at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1]
      if (url) {
        ready = true
        resolve(url)
      } else {
        process.stdout.write(line + '\n')
      }
    })
    lines.once('close', () => {
      if (!ready) reject(new Error('The server exited before reporting its listening address.'))
    })
  })
}

/** Start the installed bin directly so the test owns the server process on Windows and Unix. */
export async function withWaypointServer(
  manifestPath: string,
  applicationDir: string | URL,
  run: (origin: string, server: ChildProcess) => Promise<void>,
  environment: NodeJS.ProcessEnv = {},
): Promise<void> {
  const { bin } = JSON.parse(await readFile(manifestPath, 'utf8'))
  const cliPath = resolve(dirname(manifestPath), bin['waypoint-server'])
  const imports = environment[expectedErrorsKey]
    ? ['--import', new URL('./fixture-server-errors.ts', import.meta.url).href]
    : []

  const server = spawn(process.execPath, [...imports, cliPath], {
    cwd: applicationDir,
    env: { ...process.env, ...environment, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 90_000,
  })

  await once(server, 'spawn')
  const closed = once(server, 'close')

  try {
    await run(await listeningUrl(server.stdout), server)
  } finally {
    server.kill()
    await closed
  }
}

/** Deploy just dist to a separate application directory and run it with the installed standalone CLI. */
export async function withBuiltExample(
  application: URL,
  run: (origin: string) => Promise<void>,
  environment: NodeJS.ProcessEnv = {},
) {
  const manifest = findPackageJSON('@reduxjs/waypoint-server', new URL('package.json', application).href)
  if (!manifest) throw new Error('The example needs @reduxjs/waypoint-server installed')

  const deployment = await mkdtemp(resolve(tmpdir(), 'waypoint-deployment-'))

  try {
    await cp(new URL('dist/', application), resolve(deployment, 'dist'), { recursive: true })
    await withWaypointServer(manifest, deployment, run, environment)
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}
