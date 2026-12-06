import { once } from 'node:events'
import { createServer } from 'node:http'

import { deferred } from '../../waypoint/test/helpers/async'

type Reply = { status: number; text: string }

type Held = {
  reply: ReturnType<typeof deferred<Reply>>
  arrived: ReturnType<typeof deferred<void>>
  closed: ReturnType<typeof deferred<void>>
}

/**
 * Stand-in for the service a fixture's loaders read. Each read answers right away with its sample text, or with its
 * path when there is no sample, unless a test holds it. Requests to the application use this server's origin.
 */
export function createUpstream(samples: Record<string, string>) {
  const held = new Map<string, Held>()
  const counts = new Map<string, number>()

  const server = createServer(async (request, response) => {
    const path = request.url ?? '/'
    counts.set(path, (counts.get(path) ?? 0) + 1)

    const read = held.get(path)
    if (!read) {
      response.end(samples[path] ?? path)
      return
    }

    read.arrived.resolve()
    response.once('close', () => read.closed.resolve())

    const { status, text } = await read.reply.promise
    if (!response.destroyed) response.writeHead(status).end(text)
  })

  return {
    /** Start listening and return the origin. */
    async listen() {
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')

      const address = server.address()
      if (typeof address !== 'object' || !address) throw new Error('Expected a TCP listener')
      return `http://127.0.0.1:${address.port}`
    },

    /** Hold the next read of `path` until the test answers it. */
    hold(path: string) {
      const read: Held = { reply: deferred<Reply>(), arrived: deferred<void>(), closed: deferred<void>() }
      held.set(path, read)

      return {
        arrived: read.arrived.promise,
        closed: read.closed.promise,
        succeed: () => read.reply.resolve({ status: 200, text: samples[path] ?? path }),
        fail: () => read.reply.resolve({ status: 503, text: 'Unavailable' }),
      }
    },

    /** How many times the application read `path` since the last reset. */
    requests(path: string) {
      return counts.get(path) ?? 0
    },

    /** Answer the reads a test left held, then forget the holds and counts. */
    reset() {
      for (const { reply } of held.values()) reply.resolve({ status: 200, text: '' })
      held.clear()
      counts.clear()
    },

    async close() {
      const closed = once(server, 'close')
      server.close()
      server.closeAllConnections()
      await closed
    },
  }
}
