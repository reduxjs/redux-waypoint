import type * as FlightServer from '@vitejs/plugin-rsc/rsc/server'
import type * as FlightConsumer from '@vitejs/plugin-rsc/ssr'
import type { ViteDevServer } from 'vite'

import { fileURLToPath } from 'node:url'
import { createServer, isRunnableDevEnvironment } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { createPromiseReader, observeRecord } from '../../waypoint/src/modules/promise-reader'
import { ModuleSelection } from '../../waypoint/src/server/module-selection'
import { createDefaultStore } from '../../waypoint/src/store'
import { deferred } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'

let server: ViteDevServer
let encode: typeof FlightServer.renderToReadableStream
let decode: typeof FlightConsumer.createFromReadableStream

beforeAll(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('./fixtures/', import.meta.url)),
    configFile: false,
    cacheDir: '.artifacts/flight-cache',
    // Resolve the framework boundary from source on a checkout with no package builds.
    resolve: {
      alias: {
        '@reduxjs/waypoint/internal/navigation': fileURLToPath(
          new URL('../../waypoint/src/internal/navigation.ts', import.meta.url),
        ),
      },
    },
    plugins: [waypoint({ routes: [] })],
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  const { rsc: producer, ssr: consumer } = server.environments
  if (!producer || !consumer || !isRunnableDevEnvironment(producer) || !isRunnableDevEnvironment(consumer)) {
    throw new Error('Expected the RSC and SSR module runners')
  }

  encode = (await producer.runner.import<typeof FlightServer>('@vitejs/plugin-rsc/rsc/server')).renderToReadableStream
  decode = (await consumer.runner.import<typeof FlightConsumer>('@vitejs/plugin-rsc/ssr')).createFromReadableStream
})

afterAll(async () => {
  await server?.close()
})

test('selection can complete while a shared Flight field is still pending', async () => {
  const title = deferred<string>()
  const details = deferred<string>()
  const updated = new Date('2026-01-01T00:00:00Z')
  const project = { updated, bytes: Uint8Array.from(Buffer.from([1, 2, 3])) }
  const raw = {
    title: title.promise,
    details: details.promise,
    nested: { details: details.promise },
    project,
    byId: new Map([['42', project]]),
    tags: new Set(['project']),
  }

  const received = await decode<typeof raw>(encode(raw))
  expect(received.details).toBe(received.nested.details)
  expect(received.byId.get('42')).toBe(received.project)
  expect(received.project).toEqual(project)
  expect(received.tags).toEqual(raw.tags)

  const store = createDefaultStore({ pathname: '/projects/42', pattern: '/projects/:id' })
  const reader = createPromiseReader()
  const record = observeRecord(received, reader)
  if (!record) throw new Error('Expected a decoded loader record')

  const selection = new ModuleSelection(
    record,
    (_state, { read, loaderData }) => ({ title: read(loaderData.title) }),
    { file: 'project', reader, store, params: { id: '42' }, signal: new AbortController().signal },
    () => {},
  )
  const pending = selection.current()
  if (pending.status !== 'pending') throw new Error('Expected the selection to suspend')
  title.resolve('Projects')

  const { data, loaderData } = await pending.work
  expect(data).toEqual({ title: 'Projects' })
  expect(loaderData).toBe(received)

  details.resolve('Project details')
  expect(await received.nested.details).toBe('Project details')
})

test('Flight preserves the digest for a rejected loader field', async () => {
  const field = deferred<string>()
  const received = await decode<{ field: Promise<string> }>(
    encode({ field: field.promise }, { onError: () => 'project-unavailable' }),
  )
  const rejected = expect(Promise.resolve(received.field)).rejects.toMatchObject({ digest: 'project-unavailable' })
  field.reject(new Error('private database error'))
  await rejected
})

test('aborting the Flight stream rejects its outstanding loader fields', async () => {
  const controller = new AbortController()
  const field = deferred<void>()
  const raw = { field: field.promise }
  const received = await decode<typeof raw>(
    encode(raw, { signal: controller.signal, onError: () => 'request-aborted' }),
  )
  const rejected = expect(Promise.resolve(received.field)).rejects.toMatchObject({ digest: 'request-aborted' })
  controller.abort(new Error('Disconnected'))
  await rejected
  field.resolve()
})
