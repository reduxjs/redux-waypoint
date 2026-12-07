# Private notebook

A notebook where each demo user sees only their own notes. It shows how server middleware guards pages:

- **Application middleware** in `middleware.server.ts` reads a session cookie on every request and puts the user in a
  **typed request context** key made with `createContextKey`.
- **Route middleware** on the notebook layout sends visitors to the sign-in page with a `next` return address, and
  route middleware on each note answers **403** when the note belongs to someone else.
- **Loaders** read the signed-in user from the context, never from the cookie.
- **Actions** sign in and out with a POST. Their handlers answer with a **redirect** that sets or clears the cookie,
  and sign-in only returns to an address on this site.

**This is not real authentication.** The cookie holds the user's ID in plain text, with no password or signature, so
anyone can edit it to become another user. A real application checks credentials and verifies a signed session.

Ada owns notes 1 and 2, and Grace owns notes 3 and 4. Sign in as Ada and open http://127.0.0.1:3000/notes/3 to see
the 403.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-middleware... build
pnpm --filter waypoint-example-middleware start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run `pnpm --filter waypoint-example-middleware dev`.

## Read these first

1. `middleware.server.ts` reads the demo cookie and sets `currentUser` for every request.
2. `session.ts` declares the cookie name and the context keys that middleware sets and loaders read.
3. `routes/notebook.tsx` redirects visitors to sign in, then lists the signed-in user's notes.
4. `routes/note.tsx` answers 403 for someone else's note and passes the note to its loader through the context.
5. `routes/sign-in.tsx` and `routes/root.tsx` have the sign-in and sign-out actions.
