# Book catalog

The simplest way to start with Redux Waypoint: no route configuration and no store. The plugin finds the pages and
layouts in `routes/`, and each file's place in that directory decides its URL. A small book catalog shows:

- **File-based routing** with `waypoint()` and nothing else in `vite.config.ts`.
- **Shared layouts**: a root layout around every page, and a catalog layout that stays mounted for the pages under
  `/books`.
- **Index routes** that render at their directory's URL.
- A **dynamic parameter** from a `[bookId]` directory, validated by a `params` schema.
- A **validated search** schema with defaults for the genre filter and sort order. A query it rejects, such as
  `/books?sort=price`, answers 400 Bad Request before any loader runs.

The catalog lives in the server's memory.

| File                              | URL                            |
| --------------------------------- | ------------------------------ |
| `routes/layout.tsx`               | wraps every page               |
| `routes/index.tsx`                | `/`                            |
| `routes/books/layout.tsx`         | wraps the pages under `/books` |
| `routes/books/index.tsx`          | `/books`                       |
| `routes/books/[bookId]/index.tsx` | `/books/:bookId`               |

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-file-routing... build
pnpm --filter waypoint-example-file-routing start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run
`pnpm --filter waypoint-example-file-routing dev`.

## Read these first

1. `vite.config.ts` adds `waypoint()` with no options.
2. `routes/books/layout.tsx` is the catalog section's layout with its genre links.
3. `routes/books/index.tsx` validates `?genre=` and `?sort=` with a `search` schema and lists the matching books.
4. `routes/books/[bookId]/index.tsx` validates the `:bookId` parameter and shows one book.
5. `books.server.ts` holds the sample catalog, which never reaches the browser.
