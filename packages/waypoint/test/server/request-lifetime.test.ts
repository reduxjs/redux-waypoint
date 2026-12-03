import { expect, test } from 'vitest'

import { defineRoutes, index } from '../../src'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'
import { deferred } from '../helpers/async'

test.each(['complete', 'error'] as const)('releases loader work when the response ends via %s', async (ending) => {
  const loaderSignal = deferred<AbortSignal>()
  const lateField = deferred<string>()
  const routes = defineRoutes([index('page')])
  const modules = {
    page: {
      loader({ request }: { request: Request }) {
        loaderSignal.resolve(request.signal)
        return { unused: lateField.promise }
      },
      default: () => null,
    },
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
  const handle = createRequestHandler(routes, modules, createDefaultStore, (_document, lifetime) => {
    lifetime.finishSelections()
    return Promise.resolve(new Response(readable))
  })
  const incoming = new Request('https://example.org/')
  const response = await handle(incoming)
  const signal = await loaderSignal.promise
  const writer = writable.getWriter()
  const body = response.text()

  try {
    await writer.write(new TextEncoder().encode('shell'))
    expect(signal.aborted).toBe(false)

    if (ending === 'complete') {
      await writer.close()
      expect(await body).toBe('shell')
    } else {
      const error = new Error('Upstream stream failed')
      const rejected = expect(body).rejects.toBe(error)
      await writer.abort(error)
      await rejected
    }

    expect(signal.aborted).toBe(true)
    expect(incoming.signal.aborted).toBe(false)
  } finally {
    lateField.resolve('finished')
    writer.releaseLock()
  }
})

test('cancels a body returned by the renderer after the request disconnects', async () => {
  const started = deferred<void>()
  const rendered = deferred<Response>()
  const disconnect = new AbortController()
  const canceled: unknown[] = []

  const handle = createRequestHandler(
    defineRoutes([index('page')]),
    { page: { default: () => null } },
    createDefaultStore,
    () => {
      started.resolve()
      return rendered.promise
    },
  )

  const pending = handle(new Request('https://example.org/', { signal: disconnect.signal }))
  await started.promise
  disconnect.abort(new Error('Disconnected'))

  rendered.resolve(
    new Response(
      new ReadableStream({
        cancel(reason) {
          canceled.push(reason)
        },
      }),
    ),
  )
  await expect(pending).rejects.toBe(disconnect.signal.reason)
  expect(canceled).toEqual([disconnect.signal.reason])
})
