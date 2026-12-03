import { once } from 'node:events'
import { createServer } from 'node:http'

import { deferred } from '../packages/waypoint/test/helpers/async.ts'

type Field = 'detail' | 'update'

function projectRead(id: string, field: Field) {
  const started = deferred<void>()
  const closed = deferred<void>()
  const result = deferred<{ status: number; text: string }>()
  const sample = field === 'detail' ? `Server detail for ${id}` : `Update for ${id}`

  return {
    started,
    closed,
    result,
    requests: 0,
    succeed: () => result.resolve({ status: 200, text: sample }),
    fail: () => result.resolve({ status: 503, text: 'Internal service failure' }),
  }
}

export type HoldRead = (id: string, field: Field) => ReturnType<typeof projectRead>

/** The tests own the upstream connection so they can release data after observing the document or a user interaction. */
export async function withProjectService(run: (origin: string, hold: HoldRead) => Promise<void>) {
  const reads = new Map<string, ReturnType<typeof projectRead>>()
  const server = createServer(async (request, response) => {
    const read = reads.get(request.url ?? '')
    if (!read) {
      response.writeHead(404).end()
      return
    }

    read.requests++
    response.once('close', () => read.closed.resolve())
    read.started.resolve()

    const { status, text } = await read.result.promise
    if (!response.destroyed) response.writeHead(status, { 'Content-Type': 'text/plain' }).end(text)
  })

  server.listen(0, '127.0.0.1')

  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a local port')

    await run(`http://127.0.0.1:${address.port}`, (id, field) => {
      const read = projectRead(id, field)
      reads.set(`/projects/${encodeURIComponent(id)}/${field}`, read)

      return read
    })
  } finally {
    for (const read of reads.values()) read.succeed()

    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
}
