import { createServer } from 'node:http'

import { handleDocument } from './app'

const hostname = '127.0.0.1'
const port = Number(process.env.PORT ?? 3000)
const origin = `http://${hostname}:${port}`

const server = createServer(async (incoming, outgoing) => {
  try {
    const request = new Request(origin + (incoming.url ?? '/'), { method: incoming.method ?? 'GET' })
    const response = handleDocument(request)
    const body = await response.text()

    outgoing.writeHead(response.status, Object.fromEntries(response.headers))
    outgoing.end(body)
  } catch (error) {
    console.error(error)
    outgoing.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' })
    outgoing.end('Internal Server Error')
  }
})

server.listen(port, hostname, () => {
  const address = server.address()
  if (address && typeof address !== 'string') console.log(`Listening at http://${hostname}:${address.port}`)
})
