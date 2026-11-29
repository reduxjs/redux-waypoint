import type { Readable } from 'node:stream'

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'

async function listeningUrl(stdout: Readable): Promise<string> {
  for await (const line of createInterface({ input: stdout })) {
    const url = /^Listening at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1]
    if (url) return url
  }
  throw new Error('The server exited before reporting its listening address.')
}

/** Start the installed bin directly so the test owns the server process on Windows and Unix. */
export async function withWaypointServer(
  manifestPath: string,
  applicationDir: string | URL,
  run: (origin: string) => Promise<void>,
): Promise<void> {
  const { bin } = JSON.parse(await readFile(manifestPath, 'utf8'))
  const cliPath = resolve(dirname(manifestPath), bin['waypoint-server'])

  const server = spawn(process.execPath, [cliPath], {
    cwd: applicationDir,
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 30_000,
  })
  await once(server, 'spawn')
  const closed = once(server, 'close')

  try {
    await run(await listeningUrl(server.stdout))
  } finally {
    server.kill()
    await closed
  }
}
