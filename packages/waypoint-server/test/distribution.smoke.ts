import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { request } from 'node:http'
import { findPackageJSON } from 'node:module'
import { createConnection } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { withWaypointServer } from '../../../test/with-waypoint-server.ts'

/** The OS can deliver the signal after kill() returns. Probe fresh connections until the listener has closed. */
async function waitForListenerClose(origin: string) {
  const { hostname, port } = new URL(origin)
  const signal = AbortSignal.timeout(3_000)
  while (!signal.aborted) {
    const socket = createConnection(Number(port), hostname)
    try {
      await once(socket, 'connect', { signal })
    } catch (error) {
      if (!(error instanceof Error && 'code' in error)) throw error
      if (error.code === 'ECONNREFUSED') return
      // A connection racing close() can reset. Probe again to confirm the listener is gone.
      if (error.code !== 'ECONNRESET') throw error
    } finally {
      socket.destroy()
    }
    await delay(10)
  }
  signal.throwIfAborted()
}

test('the packed server serves a built application outside its installation', async (t) => {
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
      `import { appendFileSync } from 'node:fs'
      import { setTimeout } from 'node:timers/promises'

      const record = event => appendFileSync('events', event + '\\n')

      export async function startup({ signal }) {
        signal.addEventListener('abort', () => record('abort'))
        if (process.env.WAIT_FOR_ABORT) {
          console.log('Starting')
          await new Promise(resolve => signal.addEventListener('abort', resolve))
        }
        await setTimeout(10)
        record('ready')
        return async () => {
          if (process.env.STUCK_CLEANUP) await new Promise(() => {})
          await setTimeout(10)
          record('cleanup')
        }
      }

      export default request => {
        const path = new URL(request.url).pathname
        if (path === '/echo') return new Response(request.body)
        if (path === '/cancel') {
          return new Response(new ReadableStream({
            async pull(controller) {
              await setTimeout(10)
              controller.enqueue(new Uint8Array([1]))
            },
            async cancel() {
              record('cancel')
              await setTimeout(100)
              record('disposed')
            },
          }))
        }
        if (path === '/pending') return new Response(new ReadableStream())
        return new Response(path, { status: 201 })
      }`,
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

    await t.test('serves the handler and assets from a custom Vite output directory', async () => {
      const example = new URL('../../../examples/basic/', import.meta.url)
      const vite = findPackageJSON('vite', new URL('package.json', example))
      assert.ok(vite)
      const outDir = 'release/web'
      const build = join(application, outDir)
      execFileSync(
        process.execPath,
        [join(dirname(vite), 'bin/vite.js'), 'build', '--outDir', build, '--logLevel', 'error'],
        {
          cwd: example,
          stdio: 'inherit',
        },
      )

      await withWaypointServer(
        manifest,
        application,
        async (origin) => {
          const document = await fetch(origin)
          assert.equal(document.status, 200)
          assert.match(await document.text(), /Add a todo of your own/)

          const assets = join(build, 'client/assets')
          const script = (await readdir(assets)).find((file) => file.endsWith('.js'))
          assert.ok(script)
          const response = await fetch(new URL('/assets/' + script, origin))
          assert.equal(response.status, 200)
          assert.equal(await response.text(), await readFile(join(assets, script), 'utf8'))
        },
        { WAYPOINT_OUT_DIR: outDir },
      )
    })

    await t.test('an empty PORT uses the default and explicit invalid ports fail before loading the bundle', () => {
      const cli = join(dirname(manifest), 'dist/cli.mjs')
      // Use a missing build so the default-port case doesn't need port 3000 to be free on the test host.
      for (const port of ['', ' ', '3000x', '-1', '65536']) {
        const result = spawnSync(process.execPath, [cli], {
          cwd: root,
          env: { ...process.env, PORT: port, WAYPOINT_OUT_DIR: 'missing' },
          encoding: 'utf8',
        })
        assert.equal(result.status, 1)
        assert.match(result.stderr, port === '' ? /Expected an application bundle/ : /PORT must be an integer/)
      }
    })

    // Windows terminates a child directly for kill('SIGTERM') and kill('SIGINT'), bypassing JavaScript listeners.
    await t.test(
      'a signal during startup aborts and cleans up without listening',
      { skip: process.platform === 'win32' },
      async () => {
        const events = join(application, 'events')
        await writeFile(events, '')
        const child = spawn(process.execPath, [join(dirname(manifest), 'dist/cli.mjs')], {
          cwd: application,
          env: { ...process.env, PORT: '0', WAIT_FOR_ABORT: '1' },
          stdio: ['ignore', 'pipe', 'inherit'],
          timeout: 10_000,
        })

        const exited = once(child, 'exit')
        const output = text(child.stdout)
        await once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) })
        // Give the event loop time to go idle before interrupting the pending hook.
        await delay(100)
        child.kill('SIGTERM')
        assert.deepEqual(await exited, [0, null])
        assert.equal(await output, 'Starting\n')
        assert.equal(await readFile(events, 'utf8'), 'abort\nready\ncleanup\n')
      },
    )

    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      await t.test(
        `${signal} closes the listener and drains an active stream`,
        { skip: process.platform === 'win32' },
        async () => {
          const events = join(application, 'events')
          await writeFile(events, '')
          await withWaypointServer(manifest, application, async (origin, child) => {
            assert.equal(await readFile(events, 'utf8'), 'ready\n')
            const timeout = AbortSignal.timeout(10_000)
            const upload = request(new URL('/echo', origin), { method: 'POST', signal: timeout })
            const receiving = once(upload, 'response', { signal: timeout })
            upload.write('before')
            const [response] = await receiving

            const body = text(response)
            const exited = once(child, 'exit', { signal: timeout })
            const finishUpload = async () => {
              child.kill(signal)
              await waitForListenerClose(origin)
              assert.equal(await readFile(events, 'utf8'), 'ready\nabort\n')
              upload.end(' and after')
            }

            const [contents, status] = await Promise.all([body, exited, finishUpload()])
            assert.equal(contents, 'before and after')
            assert.deepEqual(status, [0, null])
            assert.equal(await readFile(events, 'utf8'), 'ready\nabort\ncleanup\n')
          })
        },
      )
    }

    await t.test(
      'shutdown waits for asynchronous body cancellation after a client disconnects',
      { skip: process.platform === 'win32' },
      async () => {
        const events = join(application, 'events')
        await writeFile(events, '')
        await withWaypointServer(manifest, application, async (origin, child) => {
          const signal = AbortSignal.timeout(10_000)
          const response = await fetch(new URL('/cancel', origin), { signal })
          const exited = once(child, 'exit', { signal })
          child.kill('SIGTERM')
          await waitForListenerClose(origin)
          assert.equal(await readFile(events, 'utf8'), 'ready\nabort\n')

          await response.body!.cancel()
          assert.deepEqual(await exited, [0, null])
          assert.equal(await readFile(events, 'utf8'), 'ready\nabort\ncancel\ndisposed\ncleanup\n')
        })
      },
    )

    await t.test('cleanup shares the shutdown deadline', { skip: process.platform === 'win32' }, async () => {
      await withWaypointServer(
        manifest,
        application,
        async (_origin, child) => {
          const exited = once(child, 'exit', { signal: AbortSignal.timeout(10_000) })
          child.kill('SIGTERM')
          assert.deepEqual(await exited, [1, null])
        },
        { STUCK_CLEANUP: '1' },
      )
    })

    await t.test(
      'the shutdown deadline ends a stream that never finishes',
      { skip: process.platform === 'win32' },
      async () => {
        await withWaypointServer(manifest, application, async (origin, child) => {
          const timeout = AbortSignal.timeout(12_000)
          const response = await fetch(new URL('/pending', origin), { signal: timeout })
          const exited = once(child, 'exit', { signal: timeout })
          const interrupted = assert.rejects(response.text())
          child.kill('SIGTERM')
          assert.deepEqual(await exited, [1, null])
          await interrupted
        })
      },
    )
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})
