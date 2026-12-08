# Article reader

A small article reader that mixes Server Components and client components without any `use client` or `use server`
directives. Waypoint decides where each route runs from its filename:

- A route file ending in **`.server.tsx`** renders as a **Server Component**. It runs only on the server, and the
  browser receives what it rendered, never its code or the data it read.
- An ordinary **`.tsx`** route is a **client component**. It renders into the first HTML and then hydrates in the
  browser, where it can hold state and handle events.
- The two **compose** through `children`: a client layout wraps Server Component pages, and a Server Component
  article renders a client route inside it.

A plain component imported into a `.server.tsx` file renders on the server too, so interactive parts belong in client
routes or managed components.

| File                         | Runs                             | What the browser receives                      |
| ---------------------------- | -------------------------------- | ---------------------------------------------- |
| `routes/reader.tsx`          | server for HTML, then in browser | its code, with the text size control           |
| `routes/articles.server.tsx` | server only                      | the rendered list of articles                  |
| `routes/article.server.tsx`  | server only                      | the rendered article, with finished paragraphs |
| `routes/read-toggle.tsx`     | server for HTML, then in browser | its code, with the "I've read this" checkbox   |
| `articles.server.ts`         | server only                      | nothing                                        |

The browser never receives the stored article text, the reading time and date formatting code, or the Server
Components' code. The articles live in the server's memory.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-rsc... build
pnpm --filter waypoint-example-rsc start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run `pnpm --filter waypoint-example-rsc dev`.

## Read these first

1. `routes.ts` registers the two `.server.tsx` Server Component routes and the client routes around and inside them.
2. `routes/reader.tsx` is the client root layout, with a text size held in `useState` that wraps every page.
3. `routes/article.server.tsx` reads an article, formats it on the server and renders the client route through
   `children`.
4. `routes/read-toggle.tsx` is the client index route rendered inside each article.
