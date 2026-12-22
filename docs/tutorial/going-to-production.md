---
title: '14. Going to Production'
description: >-
  Build Waypoint Outfitters with Vite, run the standalone server, and test the shopping experience
  before opening the store to customers.
sidebar:
  order: 14
---

So far we've run Waypoint Outfitters with a development server watching for changes. What files
would you give someone who wanted to host the shop?

Let's build the application, look at what Vite produces and run it with the standalone Waypoint
server. Then we'll see what happens to Robin's order when we restart that server.

Continue with your work from Chapter 13, or run `node checkpoints/create.ts adding-redux release` at
the project root and open `.work/release`. Stop the development server with Ctrl+C.

## Remove the delay from the reviews

Remember waiting for Mina and Cal's reviews to appear? We added a delay so we'd have time to see the
fallback. In `reviews.server.ts`, delete the import from `node:timers/promises` and the
`await wait(900)` line. Here's what's left.

```ts title="reviews.server.ts" checkpoint="going-to-production"
import { listReviews } from './catalog.server'

export async function loadReviews(id: string) {
  try {
    return { reviews: await listReviews(id), failed: false }
  } catch (error) {
    console.error(error)
    return { reviews: [], failed: true }
  }
}
```

The product page can still stream reviews when they're slow. With our local catalog, you might never
see “Loading reviews…” again.

## Build and start the server

Run these commands in your working copy, waiting for each one to finish.

```sh
pnpm typegen --check
pnpm typecheck
pnpm build
pnpm start
```

During development, Waypoint kept `waypoint.d.ts` up to date for us. A production build leaves that
file alone. `pnpm typegen --check` verifies it without writing to it. If it's missing or out of
date, run `pnpm typegen` in your working copy and try again.

While the server is running, open the new `dist/` directory in your editor. You'll find two parts of
the application we've been writing side by side.

- `client/` contains the JavaScript and CSS the browser needs, along with the images we put in
  `public/`.
- `server.mjs` is the entry point for handling requests. Keep it together with the other server
  bundles the build produced.

Suppose we uploaded just `client/` to a static host. It could serve a perfectly good illustration of
the Alder tent. What would look up the price when someone opened `/products/alder-2`? Where would we
run `openSession` or handle a cart submission?

That's the job of the server part of our build. Our `start` script runs `waypoint-server` from
`@reduxjs/waypoint-server`. It serves the browser assets and passes application requests to the
built handler. To run this setup elsewhere you'll need Node.js, the standalone server package and
the complete build output.

> If you make a change now and nothing happens, remember that we're serving the files in `dist/`.
> Stop the server, rebuild and start it again to pick up an edit.

### Change the listening address

The default URL is `http://127.0.0.1:3000/`. You can configure the standalone server with these
environment variables.

| Variable           | Default     | Purpose                                                               |
| ------------------ | ----------- | --------------------------------------------------------------------- |
| `HOST`             | `127.0.0.1` | Network interface to listen on                                        |
| `PORT`             | `3000`      | HTTP port                                                             |
| `WAYPOINT_OUT_DIR` | `dist`      | Build directory relative to the application root, or an absolute path |

If port 3000 is busy, try `PORT=3100 pnpm start` in a POSIX shell. In PowerShell, set
`$env:PORT = '3100'` before running `pnpm start`. Keep this demo on your machine.

## Visit the store as a customer

Open `http://127.0.0.1:3000/products/alder-2` directly, adjusting the port if needed. Imagine a
friend just sent you that link. You haven't visited the homepage or loaded the catalog. You should
still get a complete product page, including the header, illustration and recommendations.

Add the tent to the cart, sign in and check out with a fictional address. Copy the confirmation URL.
Try these two experiments in order.

1. Refresh the confirmation page. You can still see the same order. The server recognized your
   session cookie and found the order in your history.
2. Stop the server and run `pnpm start` again, without rebuilding. Open the very same URL. You
   should be asked to sign in. Even if you continue as Robin again, this account won't have your
   order.

You just ran exactly the same build twice. The difference is what we kept in memory. Both the
sessions and the order history lived in maps in the first Node.js process. Starting another process
gave us empty maps.

To compare with the finished project, run `node checkpoints/create.ts going-to-production finished`
at the project root. You can run the same three commands in `.work/finished`.

## Before inviting real customers

The restart experiment gives us a good place to start thinking about what we'd change for a real
shop.

- Store products, inventory, carts and orders in persistent storage. Two shoppers buying the last
  tent need a consistent answer about who got it.
- Verify customer identities, expire sessions and share them across servers. Use HTTPS and review
  the cookie's scope and security settings for your deployment.
- Replace the dummy checkout button with real payment processing before accepting money. Our demo
  only records an order.
- Monitor errors and failed checkouts without logging private customer details. Your application
  middleware module can export `reportError` to report server errors.

## You built a storefront!

Back in Chapter 1 we changed a heading and watched the browser update. Now you can start with a
friend's link to a tent, compare it with another one, read reviews while you shop, and find your way
back to your favorite from the catalog. You've even got a receipt for the trip.

One of my favorite parts of this project is how much you can learn about it by following a single
click. Take **Add to cart**. You can find the button in a React component, follow the action to the
server, and explain why the number in a different route changes when the new data comes back. Try
tracing **Pay with WayPal** the same way. This time you'll end up at a URL you can refresh.

If you'd like another project, try adding a **Buy again** button to the receipt. Where would you get
the product ID? Which price would you use if it had changed? You've already written most of the code
you'll need.

The [runnable examples](../examples/index.md) are a good way to explore one feature at a time. For
your own application, the guides to [routing](../guides/routing.md),
[middleware](../guides/server.md) and [deployment](../guides/deployment.md) go into more detail.
Keep the [API reference](../api/index.md) handy as you build.
