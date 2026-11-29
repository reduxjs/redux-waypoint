# @reduxjs/waypoint-node

Use a standard Fetch handler with a Node HTTP server. The handler receives a
`Request` and can return a `Response` or a promise for one.

```ts
import { createNodeHandler } from '@reduxjs/waypoint-node'
import { createServer } from 'node:http'

const handle = (request: Request) => new Response(new URL(request.url).pathname)
const server = createServer(createNodeHandler(handle))
server.listen(3000)
```

Request and response bodies stream through the adapter. For origin-form
requests, the socket determines the scheme and the Host header supplies the
authority. A client disconnect aborts the handler's `request.signal`.

The caller owns the listener and can shut it down with `server.close()`.
