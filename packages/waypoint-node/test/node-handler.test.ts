import { EventEmitter, once } from 'node:events'
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { expect, onTestFinished, test } from 'vitest'

import { expectConsoleError } from '../../../test/expected-console-error'
import { createNodeHandler } from '../src/index'

async function listen(handle: Parameters<typeof createNodeHandler>[0], host = '127.0.0.1'): Promise<string> {
  const server = createServer(createNodeHandler(handle))
  server.listen(0, host)
  await once(server, 'listening')
  onTestFinished(async () => {
    const closed = once(server, 'close')

    server.close()
    server.closeAllConnections()
    await closed
  })

  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected a TCP listener.')

  const hostname = address.family === 'IPv6' ? `[${address.address}]` : address.address

  return `http://${hostname}:${address.port}`
}

test('adapts the URL, method, headers, binary body, status and individual cookies', async () => {
  const origin = await listen(async (request) => {
    expect(request.url).toBe(`${origin}//files/a%2Fb?q=1`)
    expect(request.method).toBe('POST')
    expect(request.headers.get('x-example')).toBe('waypoint')

    return new Response(request.body, {
      status: 201,
      statusText: 'Stored',
      headers: [
        ['set-cookie', 'one=1; Expires=Wed, 09 Jun 2027 10:18:14 GMT'],
        ['set-cookie', 'two=2'],
        ['x-result', 'ok'],
      ],
    })
  })

  const bytes = new Uint8Array([0, 255, 1, 7])
  const response = await fetch(origin + '//files/a%2Fb?q=1', {
    method: 'POST',
    headers: { 'x-example': 'waypoint', 'x-forwarded-host': 'proxy.example', 'x-forwarded-proto': 'https' },
    body: bytes,
  })

  expect(response.status).toBe(201)
  expect(response.statusText).toBe('Stored')
  expect(response.headers.get('x-result')).toBe('ok')
  expect(response.headers.getSetCookie()).toEqual(['one=1; Expires=Wed, 09 Jun 2027 10:18:14 GMT', 'two=2'])
  expect(await response.bytes()).toEqual(bytes)
})

test('delivers an initial body chunk while the response stream is still open', async () => {
  const events = new EventEmitter()
  const origin = await listen(() => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        events.once('continue', () => {
          controller.enqueue(new Uint8Array([2]))
          controller.close()
        })
      },
    })

    return new Response(body)
  })

  const response = await fetch(origin, { signal: AbortSignal.timeout(5000) })
  const reader = response.body!.getReader()
  expect(await reader.read()).toEqual({ done: false, value: new Uint8Array([1]) })

  events.emit('continue')
  expect(await reader.read()).toEqual({ done: false, value: new Uint8Array([2]) })
  expect((await reader.read()).done).toBe(true)
})

test('disconnect cancels an idle response without waiting for another chunk', async () => {
  const events = new EventEmitter()
  const body = new ReadableStream({
    cancel() {
      events.emit('canceled')
    },
  })
  const origin = await listen(() => new Response(body))
  const response = await fetch(origin)
  const canceled = once(events, 'canceled', { signal: AbortSignal.timeout(3000) })
  await response.body!.cancel()
  await canceled
})

test('cancels the unused body for HEAD while preserving response metadata', async () => {
  const events = new EventEmitter()
  const canceled = once(events, 'cancel')
  const origin = await listen(
    () =>
      new Response(
        new ReadableStream({
          cancel: () => {
            events.emit('cancel')
          },
        }),
        {
          headers: { 'content-length': '42' },
        },
      ),
  )

  const response = await fetch(origin, { method: 'HEAD' })

  expect(response.status).toBe(200)
  expect(response.headers.get('content-length')).toBe('42')
  expect(await response.text()).toBe('')

  await canceled
})

test('serves an internal error when the handler rejects before sending headers', async () => {
  const failure = new Error('private failure details')
  expectConsoleError(failure)

  const origin = await listen(async () => {
    throw failure
  })
  const response = await fetch(origin)

  expect(response.status).toBe(500)
  expect(await response.text()).toBe('Internal Server Error')
})

test('aborts the Fetch request when the client disconnects', async () => {
  const events = new EventEmitter()
  const started = once(events, 'started')
  const aborted = once(events, 'aborted')
  const origin = await listen(async (request) => {
    const disconnected = once(request.signal, 'abort')

    events.emit('started')
    await disconnected
    events.emit('aborted')

    return new Response(null)
  })

  const controller = new AbortController()
  const response = fetch(origin, { signal: controller.signal })
  await started
  controller.abort()

  await expect(response).rejects.toThrow()
  await aborted
})

test.each(['127.0.0.1', '::1'])('uses the %s listener for HTTP/1.0 requests without Host', async (host) => {
  const origin = await listen((request) => new Response(request.url), host)
  const client = connect(Number(new URL(origin).port), host)
  client.write('GET /origin?q=1 HTTP/1.0\r\n\r\n')
  client.setEncoding('utf8')
  let response = ''
  for await (const chunk of client) response += chunk

  expect(response).toContain('200 OK')
  expect(response).toContain(origin + '/origin?q=1')
})

test('uses the authority provided by an absolute-form HTTP target', async () => {
  const origin = await listen((request) => new Response(request.url))
  const client = connect(Number(new URL(origin).port), '127.0.0.1')
  client.write('GET https://example.com/path?q=1 HTTP/1.0\r\nHost: proxy.example\r\n\r\n')
  client.setEncoding('utf8')
  let response = ''
  for await (const chunk of client) response += chunk

  expect(response).toContain('https://example.com/path?q=1')
})

test('represents a request without body framing or with zero content length as bodyless', async () => {
  const origin = await listen((request) => new Response(request.body === null ? 'absent' : 'present'))

  for (const method of ['DELETE', 'POST']) {
    const response = await fetch(origin, { method })
    expect(await response.text()).toBe('absent')
  }
})
