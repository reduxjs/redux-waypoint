---
title: '14. Going to Production'
sidebar:
  order: 14
---

You've followed a shopper from the homepage to a saved order. So far Vite has served the
store while you edit it. Let's run the app the way a visitor would receive it from a Node.js server.

## What you'll learn

- Build and serve the complete application, including its browser assets.
- Check direct visits and distinguish deployable code from our demonstration data.

Continue from `adding-redux` or run `node checkpoints/create.ts adding-redux release` from
`waypoint-outfitters` and open `.work/release`. Stop the development server.

## Take out the delay

In `reviews.server.ts`, delete the import from `node:timers/promises` and the `await wait(900)`
line. Here's the entire file after the edit.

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

The product route can still stream reviews. When the result is fast enough you might never
see the loading message.

## Build and start the server

From your working copy, run the following commands.

```sh
pnpm typecheck
pnpm build
pnpm start
```

`pnpm typecheck` checks both TypeScript projects. `pnpm build` runs Vite and creates `dist/`.
Keep that directory together. The `server.mjs` entry handles requests, the other server
bundles support rendering, and `client/` contains the browser code, CSS and public images.

`pnpm start` runs `waypoint-server` from `@reduxjs/waypoint-server`. It serves the browser
assets and passes application requests to the built handler. A static file host alone can't run
our loaders, middleware or actions. Editing source files won't update this server. Stop it with
Ctrl+C, rebuild and start it again after changes.

### Change the listening address

By default, open `http://127.0.0.1:3000/`. The standalone server reads these environment variables.

| Variable           | Default     | Purpose                                                               |
| ------------------ | ----------- | --------------------------------------------------------------------- |
| `HOST`             | `127.0.0.1` | Network interface to listen on                                        |
| `PORT`             | `3000`      | HTTP port                                                             |
| `WAYPOINT_OUT_DIR` | `dist`      | Build directory relative to the application root, or an absolute path |

For example, in a POSIX shell run `PORT=3100 pnpm start`. In PowerShell set `$env:PORT = '3100'`
before `pnpm start`. Keep the demo on your own machine.

## Try a direct visit

1. Open `/products/alder-2` in a new tab and refresh it. Check that the tent illustration,
   description and recommendations appear.
2. Add it to the cart and visit another product. Follow **Catalog** and look for your recent
   visits. Refresh. The cart survives the reload, but the recently viewed list starts over.
3. Sign in, use fictional shipping details and place an order. Refresh the confirmation URL.
   You should still have just one order.
4. Restart the server and visit the same URL. The in-memory session is gone. You should be
   asked to sign in again.

To compare with the final checkpoint, run `node checkpoints/create.ts going-to-production finished`
at the project root. Run the same three commands in `.work/finished`.

## Before inviting real customers

The build is ready to run. Our demo store still makes important simplifications.

- Persist the product catalog, inventory, carts and orders. Check and reserve stock together
  with order creation, including when two people try for the last item.
- Replace the demo identity with verified accounts and use expiring sessions backed by shared
  storage. Configure HTTPS and cookie scope for your deployment.
- Keep private data out of browser results and logs. Monitor failed requests and order creation.
  An application middleware module can export `reportError` for server errors.
- A real purchase needs actual payment processing. Our button only creates a demonstration order.

## You built a storefront!

Congratulations on finishing all 14 chapters! Remember when the biggest change we made
to Waypoint Outfitters was editing the heading on the homepage?

Think back to the weekend trip in Chapter 1. Now you can filter the catalog to tents,
compare prices, read reviews, and find your way back to a tent you looked at earlier.
You can even place a demo order and pull up the receipt in your account.

You took Waypoint Outfitters from a single page to a working checkout, and you just ran
the whole store from a production build. That's worth celebrating!

When you're ready to build something of your own, the [runnable examples](../examples/index.md)
and the guides to [routing](../guides/routing.md), [server requests](../guides/server.md),
and [deployment](../guides/deployment.md) are good places to start. Keep the
[API reference](../api/index.md) handy as you go.
