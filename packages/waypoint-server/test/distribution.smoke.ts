import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { withWaypointServer } from '../../../test/with-waypoint-server.ts'

test('the packed server serves a built application outside its installation', async () => {
  const root = await mkdtemp(join(tmpdir(), 'waypoint-distribution-'))

  try {
    const installation = join(root, 'runner')
    const application = join(root, 'application')

    await mkdir(installation)
    await mkdir(join(application, 'dist'), { recursive: true })

    // Install only the runner directly. Resolve its adapter dependency from the other freshly packed tarball.
    for (const name of ['waypoint-node', 'waypoint-server']) {
      await copyFile(
        new URL(`../../${name}/.artifacts/package.tgz`, import.meta.url),
        join(installation, `${name}.tgz`),
      )
    }

    await writeFile(
      join(installation, 'package.json'),
      JSON.stringify({
        private: true,
        dependencies: { '@reduxjs/waypoint-server': 'file:./waypoint-server.tgz' },
      }),
    )
    await writeFile(
      join(installation, 'pnpm-workspace.yaml'),
      "overrides:\n  '@reduxjs/waypoint-node': file:./waypoint-node.tgz\n",
    )

    const pnpm = process.env.npm_execpath
    assert.ok(pnpm, 'Run this test through pnpm pack:check')

    execFileSync(pnpm, ['install', '--offline', '--no-frozen-lockfile', '--store-dir', join(root, 'store')], {
      cwd: installation,
      stdio: 'pipe',
      timeout: 30_000,
    })

    await writeFile(
      join(application, 'dist/server.mjs'),
      `export default request => new Response(new URL(request.url).pathname, { status: 201 })`,
    )
    await mkdir(join(application, 'dist/client'))
    await writeFile(join(application, 'dist/client/app.js'), 'export const hydrated = true')

    const manifest = join(installation, 'node_modules/@reduxjs/waypoint-server/package.json')

    await withWaypointServer(manifest, application, async (origin) => {
      const response = await fetch(new URL('/packed', origin), { signal: AbortSignal.timeout(5_000) })
      assert.equal(response.status, 201)
      assert.equal(await response.text(), '/packed')

      const asset = await fetch(new URL('/app.js', origin), { signal: AbortSignal.timeout(5_000) })
      assert.equal(asset.status, 200)
      assert.match(asset.headers.get('Content-Type') ?? '', /javascript/)
      assert.equal(await asset.text(), 'export const hydrated = true')
    })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
