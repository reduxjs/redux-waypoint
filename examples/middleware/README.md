# Private notebook

A private notebook uses application middleware to identify the signed-in user and route middleware to check who can read each note.

**This is a demo without authentication.** Anyone can choose either user. The [sign-in action](./routes/sign-in.tsx) generates a random ID for the [cookie](./session.ts) and stores the user under that ID in the notebook's [in-memory Map](./notebook.server.ts). Middleware looks up the ID and shares the user through request context. [Sign-out](./routes/root.tsx) removes the entry and clears the cookie.

The Map lives in a single server process. Restarting the server forgets every sign-in. A cookie expiring in the browser leaves its entry in memory. Applications own authentication, storage, expiration and cleanup.

The `scriptPolicy` middleware in [middleware.server.ts](./middleware.server.ts) creates a fresh nonce for the document GET and sets its matching CSP header. This also covers the GET that renders an invalid native form submission.

The production build works with this policy. On the Vite development server, React’s RSC debugging code uses `eval` to reconstruct server call stacks. With this policy the page hydrates, but the browser reports blocked evaluations and those debugging features are limited. HMR also needs its WebSocket origin permitted if you restrict `connect-src`.
