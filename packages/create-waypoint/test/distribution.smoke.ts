import type { TestContext } from 'node:test'

import assert from 'node:assert/strict'
import { exec, execFileSync, execSync, spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { promisify, stripVTControlCharacters } from 'node:util'

import { withWaypointServer } from '../../../test/with-waypoint-server.ts'
import { environment } from './environment.ts'

/** Serve the real tarballs under their public names so both create and install run against the unmodified manifests. */
async function localRegistry(t: TestContext) {
  const responses = new Map<string, Buffer | string>()
  const registry = createServer((request, response) => {
    const path = decodeURIComponent(request.url ?? '')
    // The registry setting covers the entire @reduxjs scope. Only Toolkit comes from npm.
    if (path === '/@reduxjs/toolkit') {
      response.writeHead(302, { location: 'https://registry.npmjs.org/@reduxjs%2ftoolkit' })
    } else if (!responses.has(path)) {
      response.statusCode = 404
    }
    response.end(responses.get(path))
  })
  t.after(() => registry.close())
  registry.listen(0, '127.0.0.1')
  await once(registry, 'listening')
  const address = registry.address()
  assert.ok(address && typeof address === 'object')
  const url = `http://127.0.0.1:${address.port}`

  for (const directory of ['create-waypoint', 'waypoint', 'waypoint-vite', 'waypoint-node', 'waypoint-server']) {
    const input = await readFile(new URL(`../../${directory}/.artifacts/package.tgz`, import.meta.url))
    const manifest = JSON.parse(
      execFileSync('tar', ['-xOzf', '-', 'package/package.json'], { input, encoding: 'utf8' }),
    )
    const { name, version } = manifest
    const integrity = 'sha512-' + createHash('sha512').update(input).digest('base64')
    const dist = { integrity, tarball: `${url}/${directory}.tgz` }
    responses.set('/' + directory + '.tgz', input)
    responses.set(
      '/' + name,
      JSON.stringify({
        name,
        'dist-tags': { latest: version },
        versions: { [version]: { ...manifest, dist } },
        // Satisfy pnpm's minimum release age for these local builds.
        time: { [version]: '2025-01-01T00:00:00Z' },
      }),
    )
  }
  return url
}

async function checkHome(origin: string) {
  const response = await fetch(origin, { signal: AbortSignal.timeout(15_000) })
  assert.equal(response.status, 200)
  assert.match(await response.text(), /<h1>Hello, Waypoint!<\/h1>/)
}

// Start the installed executable directly. Terminating a package-manager wrapper can leave Vite running on Windows.
async function checkDevelopment(app: string) {
  const vite = join(app, 'node_modules/vite/bin/vite.js')
  const server = spawn(process.execPath, [vite, '--host', '127.0.0.1', '--port', '0'], {
    cwd: app,
    stdio: ['pipe', 'pipe', 'inherit'],
    timeout: 60_000,
  })
  await once(server, 'spawn')
  const closed = once(server, 'close')
  try {
    const lines = createInterface({ input: server.stdout, crlfDelay: Infinity })
    for await (const line of lines) {
      const origin = stripVTControlCharacters(line).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0]
      if (origin) {
        await checkHome(origin)
        return
      }
    }
    assert.fail('Vite exited before reporting its listening address.')
  } finally {
    server.kill()
    await closed
  }
}

for (const manager of ['npm', 'pnpm']) {
  test(`${manager} create installs a working Minimal application outside the workspace`, async (t) => {
    const cwd = await mkdtemp(join(await realpath(tmpdir()), 'create-waypoint-'))
    t.after(() => rm(cwd, { recursive: true, force: true, maxRetries: 3 }))
    const url = await localRegistry(t)

    const config = join(cwd, 'registry.npmrc')
    await writeFile(config, `@reduxjs:registry=${url}/\n`)
    const env = {
      ...environment,
      npm_config_userconfig: config,
      npm_config_cache: join(cwd, 'npm-cache'),
      // npm 12 requires an opt-in for the template's direct Toolkit preview tarball until 2.18 ships.
      npm_config_allow_remote: 'root',
      XDG_CACHE_HOME: join(cwd, 'cache'),
      pnpm_config_store_dir: join(cwd, 'store'),
      npm_config_yes: 'true',
      npm_config_audit: 'false',
    }

    const command =
      manager === 'npm'
        ? 'npm create @reduxjs/waypoint@latest my-app -- --yes --no-git'
        : 'pnpm create @reduxjs/waypoint@latest my-app --yes --no-git'
    const { stdout } = await promisify(exec)(command, { cwd, env, timeout: 120_000 })
    assert.ok(stdout.includes(manager === 'npm' ? 'npm run dev' : 'pnpm dev'), stdout)

    const app = join(cwd, 'my-app')
    const options = { cwd: app, env, stdio: 'inherit', timeout: 60_000 } as const
    await readFile(join(app, manager === 'npm' ? 'package-lock.json' : 'pnpm-lock.yaml'))
    await readFile(join(app, '.gitignore'))

    // Vite dev regenerates stale application types. Check the bundled declarations first.
    execSync(`${manager} run typecheck`, options)
    execSync(`${manager} exec -- waypoint typegen --check`, options)
    await checkDevelopment(app)
    execSync(`${manager} run build`, options)
    await withWaypointServer(join(app, 'node_modules/@reduxjs/waypoint-server/package.json'), app, checkHome)
  })
}
