import type { IncomingMessage, ServerResponse } from 'node:http'

import { once } from 'node:events'
import { createServer } from 'node:http'

import { deferred } from '../packages/waypoint/test/helpers/async.ts'

type Field = 'activity' | 'detail' | 'members' | 'summary' | 'update'

type Reply = { status: number; text: string }

/** One request for a held read, which a test can answer on its own instead of through `succeed()` or `fail()`. */
export type Arrival = {
  browser: boolean
  authorization: string | undefined
  closed: Promise<void>
  respond(status: number, text: string): void
}

const contentTypes: Record<Field, string> = {
  activity: 'text/plain',
  detail: 'text/plain',
  members: 'application/json',
  summary: 'application/json',
  update: 'text/plain',
}

function sample(id: string, field: Field) {
  if (field === 'summary') return JSON.stringify({ id, openTasks: 3 })
  if (field === 'members') return JSON.stringify({ id, members: [`Lead for ${id}`, `Reviewer for ${id}`] })

  if (field === 'activity') return `Recent activity for ${id}`

  return field === 'detail' ? `Server detail for ${id}` : `Update for ${id}`
}

function projectRead(id: string, field: Field) {
  const started = deferred<void>()
  const closed = deferred<void>()
  const result = deferred<Reply>()

  // Requests and next() calls pair up in order, whichever happens first.
  const arrivals: ReturnType<typeof deferred<Arrival>>[] = []
  const arrival = (index: number) => (arrivals[index] ??= deferred<Arrival>())
  let taken = 0

  const read = {
    started,
    closed,
    result,
    requests: 0,
    browserRequests: 0,
    succeed: () => result.resolve({ status: 200, text: sample(id, field) }),
    fail: () => result.resolve({ status: 503, text: 'Internal service failure' }),
    next: () => arrival(taken++).promise,
  }

  async function receive(request: IncomingMessage, response: ServerResponse) {
    // Browsers send Origin with cross-origin requests. Node's fetch sends none.
    const browser = request.headers.origin !== undefined
    const reply = deferred<Reply>()
    const requestClosed = deferred<void>()

    if (browser) read.browserRequests++
    arrival(read.requests++).resolve({
      browser,
      authorization: request.headers.authorization,
      closed: requestClosed.promise,
      respond: (status, text) => reply.resolve({ status, text }),
    })
    response.once('close', () => {
      requestClosed.resolve()
      closed.resolve()
    })
    started.resolve()

    const { status, text } = await Promise.race([reply.promise, result.promise])
    const contentType = status < 400 ? contentTypes[field] : 'text/plain'
    if (!response.destroyed) response.writeHead(status, { 'Content-Type': contentType }).end(text)
  }

  return { read, receive }
}

export type HoldRead = (id: string, field: Field) => ReturnType<typeof projectRead>['read']

/** The tests own the upstream connection so they can release data after observing the document or a user interaction. */
export async function withProjectService(run: (origin: string, hold: HoldRead) => Promise<void>) {
  const reads = new Map<string, ReturnType<typeof projectRead>>()
  const server = createServer(async (request, response) => {
    // Browsers read summaries from this origin directly.
    response.setHeader('Access-Control-Allow-Origin', '*')
    if (request.method === 'OPTIONS') {
      response.writeHead(204, { 'Access-Control-Allow-Headers': '*' }).end()
      return
    }

    const path = request.url ?? ''
    const held = reads.get(path)
    if (held) {
      await held.receive(request, response)
      return
    }

    // Tests about other reads can render pages that show a summary or members without holding them.
    const summaryId = /^\/projects\/([^/]+)\/summary$/.exec(path)?.[1]
    if (summaryId !== undefined) {
      const body = sample(decodeURIComponent(summaryId), 'summary')
      response.writeHead(200, { 'Content-Type': contentTypes.summary }).end(body)
      return
    }

    // Only the workspace fixture's signed-in users have a credential for project members.
    const membersId = /^\/projects\/([^/]+)\/members$/.exec(path)?.[1]
    if (membersId !== undefined) {
      if (!request.headers.authorization?.startsWith('Bearer demo-token-')) {
        response.writeHead(401).end()
        return
      }

      const body = sample(decodeURIComponent(membersId), 'members')
      response.writeHead(200, { 'Content-Type': contentTypes.members }).end(body)
      return
    }

    response.writeHead(404).end()
  })

  server.listen(0, '127.0.0.1')

  try {
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a local port')

    await run(`http://127.0.0.1:${address.port}`, (id, field) => {
      const held = projectRead(id, field)
      reads.set(`/projects/${encodeURIComponent(id)}/${field}`, held)

      return held.read
    })
  } finally {
    for (const { read } of reads.values()) read.succeed()

    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
}
