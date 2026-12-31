import type { CloseEvent, MessageEvent } from 'miniflare'

import type { ServerMessage } from '../cursors/protocol'

import { readBuildOutput } from '@cloudflare/build-output-utils'
import { Miniflare, MiniflareWorkerConfigSchema, WebSocket } from 'miniflare'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const production = 'https://waypoint.reduxjs.org'
const branch = 'https://live-cursors-redux-waypoint.timdorr.workers.dev'
const deployment = 'https://88a79edb-redux-waypoint.timdorr.workers.dev'

/** Read the deployment manifest just as cf does, then give workerd the bytes of every packaged module. */
async function packagedWorker() {
  const { rootConfig, workers } = await readBuildOutput(join(import.meta.dirname, '../dist'))
  const { config, bundleDir, assetsDir } = workers.default
  const preview = rootConfig.buildContext.isPreview
  const { manifest } = config
  assert.ok(manifest && bundleDir && assetsDir)
  assert.equal(config.name, 'redux-waypoint')
  assert.equal(config.env, undefined)
  assert.deepEqual(config.domains, preview ? undefined : ['waypoint.reduxjs.org'])
  assert.deepEqual(config.exports, { CursorRoom: { type: 'durable-object', storage: 'sqlite' } })
  assert.equal(config.compatibilityDate, '2026-12-08')
  assert.deepEqual(config.compatibilityFlags, ['nodejs_compat'])

  const files = Object.entries(manifest.modules).map(([name, { type }]) => {
    const contents = readFileSync(join(bundleDir, name))
    return [name, { type, contents }] as const
  })
  const workerConfig = MiniflareWorkerConfigSchema.parse({
    ...config,
    manifest: { mainModule: manifest.mainModule, modulesRoot: bundleDir, modules: Object.fromEntries(files) },
    assets: { ...config.assets, directory: assetsDir, hasUserWorker: true },
  })
  const worker = new Miniflare({ cf: false, enableDevRegistry: false, workers: [{ config: workerConfig }] })

  return { worker, preview }
}

async function message(socket: WebSocket): Promise<ServerMessage> {
  const { data } = await new Promise<MessageEvent>((resolve) =>
    socket.addEventListener('message', resolve, { once: true }),
  )
  assert.ok(typeof data === 'string')
  return JSON.parse(data)
}

async function disconnect(socket: WebSocket, code?: number, reason?: string) {
  const reply = new Promise<CloseEvent>((resolve) => socket.addEventListener('close', resolve, { once: true }))
  socket.close(code, reason)

  const event = await reply
  assert.equal(socket.readyState, WebSocket.READY_STATE_CLOSED)
  // 1005 represents an empty Close frame and cannot itself be sent.
  assert.equal(event.code, code ?? 1005)
  assert.equal(event.reason, reason ?? '')
}

async function connect(worker: Miniflare, origin: string) {
  const response = await worker.dispatchFetch(origin + '/cursors/home', {
    headers: { Upgrade: 'websocket', Origin: origin },
    cf: { country: 'GB' },
  })
  assert.equal(response.status, 101)
  const socket = response.webSocket
  assert.ok(socket)

  const initial = message(socket)
  socket.accept()
  const snapshot = await initial
  assert.equal(snapshot.type, 'snapshot')
  return { socket, snapshot }
}

test('the packaged website serves Waypoint, static docs and the cursor room', { timeout: 30_000 }, async (t) => {
  const { worker, preview } = await packagedWorker()
  t.after(() => worker.dispose())
  const origin = preview ? branch : production

  const home = await worker.dispatchFetch(origin + '/', { headers: { Cookie: 'waypoint-theme=dark' } })
  assert.equal(home.status, 200)
  const html = await home.text()
  assert.match(html, /<html [^>]*data-theme="dark"/)
  assert.match(html, /Powered by Redux/)

  for (const base of ['/docs/', '/docs/next/']) {
    const docs = await worker.dispatchFetch(origin + base + 'getting-started/introduction/')
    assert.equal(docs.status, 200)
    const page = await docs.text()
    assert.match(page, /<title>Introduction \| Redux Waypoint/)
    assert.ok(page.includes(`<link rel="canonical" href="${production}${base}getting-started/introduction/"`))
    assert.equal(page.includes('name="robots" content="noindex"'), preview || base === '/docs/next/')

    const search = await worker.dispatchFetch(origin + base + 'pagefind/pagefind-entry.json')
    assert.equal(search.status, 200)
    assert.match(await search.text(), /"page_count":\s*[1-9]/)

    const starter = await worker.dispatchFetch(origin + base + 'downloads/waypoint-outfitters.zip')
    assert.equal(starter.status, 200)
    assert.equal(Buffer.from(await starter.arrayBuffer()).toString('ascii', 0, 2), 'PK')
  }

  const endpoint = origin + '/cursors/home'
  for (const method of ['GET', 'POST']) {
    const response = await worker.dispatchFetch(endpoint, { method, headers: { Origin: origin } })
    assert.equal(response.status, 426)
  }

  for (const headers of [{ Upgrade: 'websocket' }, { Upgrade: 'websocket', Origin: preview ? production : branch }]) {
    const response = await worker.dispatchFetch(endpoint, { headers })
    assert.equal(response.status, 403)
  }

  const first = await connect(worker, origin)
  assert.equal(first.snapshot.cursors.length, 1)
  assert.equal(first.snapshot.cursors[0]?.country, 'GB')

  // Waking the object must recover the first visitor from the socket attachment.
  await worker.unsafeEvictDurableObject('redux-waypoint', 'CursorRoom', { name: 'home', webSockets: 'hibernate' })
  const joined = message(first.socket)
  const second = await connect(worker, preview ? deployment : production)
  assert.notEqual(first.snapshot.id, second.snapshot.id)
  assert.deepEqual(second.snapshot.cursors[0], first.snapshot.cursors[0])
  assert.deepEqual(await joined, { type: 'join', cursor: second.snapshot.cursors[1] })

  const moved = message(second.socket)
  first.socket.send(JSON.stringify({ type: 'move', x: 0.25, y: 0.8 }))
  assert.deepEqual(await moved, { type: 'positions', positions: [{ id: first.snapshot.id, x: 0.25, y: 0.8 }] })

  await worker.unsafeEvictDurableObject('redux-waypoint', 'CursorRoom', { name: 'home', webSockets: 'hibernate' })
  await t.test('an idle room acknowledges Close frames and notifies peers', { timeout: 3000 }, async () => {
    const left = message(second.socket)
    await disconnect(first.socket, 4000, 'Leaving the homepage')
    assert.deepEqual(await left, { type: 'leave', id: first.snapshot.id })
    await disconnect(second.socket)
  })
})
