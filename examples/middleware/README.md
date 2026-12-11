# Private notebook

A private notebook uses application middleware to identify the signed-in user and route middleware to check who can read each note.

The `scriptPolicy` middleware in [middleware.server.ts](./middleware.server.ts) creates a fresh nonce for the document GET and sets its matching CSP header. This also covers the GET that renders an invalid native form submission.

The production build works with this policy. On the Vite development server, React’s RSC debugging code uses `eval` to reconstruct server call stacks. With this policy the page hydrates, but the browser reports blocked evaluations and those debugging features are limited. HMR also needs its WebSocket origin permitted if you restrict `connect-src`.
