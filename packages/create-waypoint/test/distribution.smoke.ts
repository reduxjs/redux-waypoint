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

import { checkDestination, destinations } from '../../../test/example-destinations.ts'
import { withWaypointServer } from '../../../test/with-waypoint-server.ts'
import { environment } from './environment.ts'

/** Serve the real tarballs under their public names so both create and install run against the unmodified manifests. */
async function localRegistry(t: TestContext) {
  // npm 12 requires the tarball URL to match the configured registry for the entire @reduxjs scope.
  // Keep Toolkit's registry metadata and integrity, redirecting only the download to npm.
  const { version } = JSON.parse(
    await readFile(new URL('../../waypoint/node_modules/@reduxjs/toolkit/package.json', import.meta.url), 'utf8'),
  )
  const response = await fetch(`https://registry.npmjs.org/@reduxjs%2ftoolkit/${version}`, {
    signal: AbortSignal.timeout(30_000),
  })
  assert.ok(response.ok)
  const toolkit = JSON.parse(await response.text())
  const tarball = toolkit.dist.tarball

  const responses = new Map<string, Buffer | string>()
  const registry = createServer((request, response) => {
    const path = decodeURIComponent(request.url ?? '')
    if (path === '/toolkit.tgz') {
      response.writeHead(302, { location: tarball })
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

  function register(manifest: { name: string; version: string }, file: string, integrity: string) {
    const { name, version } = manifest
    const dist = { integrity, tarball: url + '/' + file }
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

  register(toolkit, 'toolkit.tgz', toolkit.dist.integrity)
  for (const directory of ['create-waypoint', 'waypoint', 'waypoint-vite', 'waypoint-node', 'waypoint-server']) {
    const input = await readFile(new URL(`../../${directory}/.artifacts/package.tgz`, import.meta.url))
    const manifest = JSON.parse(
      execFileSync('tar', ['-xOzf', '-', 'package/package.json'], { input, encoding: 'utf8' }),
    )
    const integrity = 'sha512-' + createHash('sha512').update(input).digest('base64')
    responses.set('/' + directory + '.tgz', input)
    register(manifest, directory + '.tgz', integrity)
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
  test(`${manager} create installs standalone applications outside the workspace`, async (t) => {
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

    // Share the registry and package cache, but install each app from its own unmodified manifest.
    const templates = ['minimal']
    if (process.env.WAYPOINT_TEST_ALL_EXAMPLES !== 'false') {
      for (const name of Object.keys(destinations)) {
        // Exercise npm's extra argument separator with Forms and share pnpm's store across the rest.
        const installer = name === 'forms' ? 'npm' : 'pnpm'
        if (manager === installer) templates.push(name)
      }
    }

    for (const name of templates) {
      await t.test(name, async () => {
        const directory = 'my-' + name
        const template = name === 'minimal' ? '' : ` --template ${name}`
        const command =
          manager === 'npm'
            ? `npm create @reduxjs/waypoint@latest ${directory} -- --yes --no-git${template}`
            : `pnpm create @reduxjs/waypoint@latest ${directory} --yes --no-git${template}`
        const { stdout } = await promisify(exec)(command, { cwd, env, timeout: 120_000 })
        assert.ok(stdout.includes(manager === 'npm' ? 'npm run dev' : 'pnpm dev'), stdout)

        const app = join(cwd, directory)
        const options = { cwd: app, env, stdio: 'inherit', timeout: 60_000 } as const
        await readFile(join(app, manager === 'npm' ? 'package-lock.json' : 'pnpm-lock.yaml'))
        await readFile(join(app, '.gitignore'))

        // Vite dev regenerates stale application types. Check the bundled declarations first.
        execSync(`${manager} run typecheck`, options)
        execSync(`${manager} exec -- waypoint typegen --check`, options)
        if (name === 'minimal') await checkDevelopment(app)
        execSync(manager === 'npm' ? 'npm run build -- --logLevel error' : 'pnpm run build --logLevel error', options)

        const server = join(app, 'node_modules/@reduxjs/waypoint-server/package.json')
        const destination = destinations[name]
        await withWaypointServer(server, app, (origin) =>
          destination ? checkDestination(origin, destination) : checkHome(origin),
        )
      })
    }
  })
}
