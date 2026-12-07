# Project activity feed

A paginated activity feed for two projects, built with RTK Query. It shows how Waypoint works with the parts of RTK
Query that a growing list needs:

- **Infinite queries**: the feed is one `infiniteQuery` endpoint. The route loader fetches the first page on the
  server, and "Load older activity" fetches the next page in the browser.
- **Batched lookups**: each page asks for all of its authors in one request instead of one request per update.
- **Mutations with tag invalidation**: posting an update runs a Waypoint action, then invalidates the project's
  `Activity` tag, so RTK Query fetches every loaded page again.
- **Pagination**: the API answers whether there are older updates, and the button only shows while there are.

The feed lives in the server's memory, so it resets when the server restarts. The JSON API it reads is served by the
example's own application middleware, so it needs no other service.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-activity-feed... build
pnpm --filter waypoint-example-activity-feed start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run
`pnpm --filter waypoint-example-activity-feed dev`.

## Read these first

1. `feed-api.ts` defines the RTK Query API: the `getActivity` infinite query, the batched `getAuthors` query and the
   `Activity` tag.
2. `routes/activity.tsx` loads the first page and its authors in its `loader`, posts updates with an action, and
   invalidates the feed after a successful post.
3. `middleware.server.ts` answers the JSON API under `/api` and gives server-side queries the site's origin, which
   `store.ts` passes to RTK Query.
4. `feed.server.ts` holds the sample activity and authors.
