---
title: Server requests and responses
sidebar:
  label: Server
  order: 4
---

The private notebook shows how to check access before loading a page. Follow a request for a note through
three files.

1. [Application middleware](../../examples/middleware/middleware.server.ts) reads a demo cookie and puts
   the current user in the request context.
2. [Notebook middleware](../../examples/middleware/routes/notebook.tsx) redirects visitors who haven't
   signed in.
3. [Note middleware](../../examples/middleware/routes/note.tsx) checks ownership. It can answer with a
   `403` or `404` response before the loader runs.

The [demo cookie](../../examples/middleware/session.ts) holds a random ID. The notebook looks it up in
its own in-memory Map. Anyone can choose a demo user without credentials. See [Reading and writing
cookies](./cookies.md) for how to use `createCookie` in middleware, loaders and actions.

To see a page render with a custom HTTP status, look at the [missing todo](../../examples/basic/routes/todo.tsx).
For cache headers, see the [book catalog](../../examples/file-routing/routes/books/index.tsx).

[All guides](./index.md)
