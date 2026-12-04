import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readDocument } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const application = new URL('../', import.meta.url)

test(
  'a failed Server Component loader reaches the enclosing Error inside the streamed layout',
  { timeout: 30_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const detail = hold('archived', 'detail')
      const update = hold('archived', 'update')

      await withBuiltExample(
        application,
        async (origin) => {
          const response = await fetch(new URL('/projects/archived', origin), { signal: AbortSignal.timeout(15_000) })
          assert.equal(response.status, 200)

          const read = readDocument(response)
          const shell = await read('Loading project details')

          assert.match(shell, /<h1>Projects<\/h1>/)
          assert.doesNotMatch(shell, /<article id="project">/)

          await Promise.all([detail.started.promise, update.started.promise])

          detail.fail()
          const html = await read()

          assert.match(html, /<p id="project-error">Project unavailable<\/p>/)
          assert.doesNotMatch(shell + html, /Project service failed|Internal service failure/)
        },
        { PROJECT_SERVICE_ORIGIN: service },
      )
    })
  },
)

test('disconnecting a pending document aborts its loader reads', { timeout: 30_000 }, async () => {
  await withProjectService(async (service, hold) => {
    const detail = hold('cancel', 'detail')
    const update = hold('cancel', 'update')

    await withBuiltExample(
      application,
      async (origin) => {
        const controller = new AbortController()

        try {
          const response = await fetch(new URL('/projects/cancel', origin), { signal: controller.signal })
          const read = readDocument(response)
          await read('Loading project details')
          await Promise.all([detail.started.promise, update.started.promise])
          controller.abort()

          await assert.rejects(read())
          await Promise.all([detail.closed.promise, update.closed.promise])
        } finally {
          controller.abort()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
})

for (const accept of ['text/html', 'text/x-component']) {
  test(`canceling the built ${accept} response closes its upstream loader reads`, { timeout: 10_000 }, async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      const detail = hold('cancel', 'detail')
      const update = hold('cancel', 'update')
      const entry = new URL('../dist/server.mjs', import.meta.url)
      const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(entry.href)

      const request = new Request('https://example.test/projects/cancel', { headers: { accept }, signal: t.signal })
      const response = await handle(request)

      assert.equal(response.status, 200)
      assert.ok(response.body)

      await Promise.all([detail.started.promise, update.started.promise])

      await response.body.cancel('Finished with the document')
      await Promise.all([detail.closed.promise, update.closed.promise])

      assert.equal(request.signal.aborted, false)
    })
  })
}

for (const accept of ['text/html', 'text/x-component']) {
  test(
    `canceling a notes ${accept} response aborts its shared and distinct loaders`,
    { timeout: 15_000 },
    async (t) => {
      await withProjectService(async (service, hold) => {
        t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })

        const alpha = hold('alpha', 'update')
        const beta = hold('beta', 'update')

        const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(
          new URL('../dist/server.mjs', import.meta.url).href
        )

        const request = new Request('https://example.test/notes/alpha', { headers: { accept }, signal: t.signal })
        const response = await handle(request)
        await Promise.all([alpha.started.promise, beta.started.promise])

        assert.equal(response.status, 200)
        assert.ok(response.body)

        await response.body.cancel()
        await Promise.all([alpha.closed.promise, beta.closed.promise])

        assert.equal(alpha.requests, 1)
        assert.equal(beta.requests, 1)
        assert.equal(request.signal.aborted, false)
      })
    },
  )
}

test('overlapping Flight requests each execute the same component input', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })

    const entry = new URL('../dist/server.mjs', import.meta.url)
    const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(entry.href)
    const request = () => new Request('https://example.test/note/shared', { headers: { Accept: 'text/x-component' } })

    const first = hold('shared', 'update')
    const earlier = await handle(request())
    await first.started.promise

    try {
      const second = hold('shared', 'update')
      const later = await handle(request())
      await second.started.promise

      second.succeed()

      assert.match(await later.text(), /Update for shared/)
      assert.equal(second.requests, 1)
      assert.equal(first.requests, 1)
    } finally {
      await earlier.body?.cancel()
      await first.closed.promise
    }
  })
})
