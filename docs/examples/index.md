---
title: Runnable examples
description: >-
  Explore runnable Redux Waypoint apps for routing, forms, streaming, RTK Query, and more. Read the
  source or run the examples locally.
sidebar:
  label: Examples
---

Each [example application](../../examples/README.md) lives in its own directory under `examples/`.
Follow the source links below to read the code without running it.

## Storefront tutorial

Build [Waypoint Outfitters](../tutorial/index.md) from the
[storefront starter](../../examples/storefront/README.md) (`storefront`). Try the complete store
with the `going-to-production` checkpoint. Follow a [cart update](../tutorial/updating-data.md),
place a [demo order](../tutorial/completing-an-order.md) and see how
[recently viewed products](../tutorial/adding-redux.md) survive client navigation.

## Run an example as a contributor

After [setting up the repository](../../CONTRIBUTING.md), run these commands from the repository
root. Replace `basic` with any directory name below to try a different app.

```sh
pnpm build
pnpm --filter ./examples/basic dev
```

## Routes and data

- [Todo list](../../examples/basic/README.md) (`basic`). Open a todo and follow its ID through the
  [route configuration](../../examples/basic/routes.ts).
- [Book catalog](../../examples/file-routing/README.md) (`file-routing`). Filter by genre, change
  the sort order, and see how the [catalog page](../../examples/file-routing/routes/books/index.tsx)
  reads the URL.
- [Project workspace](../../examples/ancestor-data/README.md) (`ancestor-data`). Star a project and
  see how the [overview](../../examples/ancestor-data/routes/overview.tsx) reads the parent route's
  data.
- [Contact editor](../../examples/forms/README.md) (`forms`). Submit a blank name, then try again
  without JavaScript. Check which fields the [save action](../../examples/forms/routes/contact.tsx)
  preserves.
- [Private notebook](../../examples/middleware/README.md) (`middleware`). Visit a private page while
  signed out and find the [redirect](../../examples/middleware/routes/notebook.tsx). Sign-in uses a
  demo cookie.

## Rendering

- [Project dashboard](../../examples/streaming/README.md) (`streaming`). Compare Atlas and Comet to
  see the [project route](../../examples/streaming/routes/project.tsx) handle slow and failed
  requests.
- [Product comparison](../../examples/managed-components/README.md) (`managed-components`). Add
  another product and watch its [card](../../examples/managed-components/components/ProductCard.tsx)
  load separately.
- [Article reader](../../examples/rsc/README.md) (`rsc`). Mark an article as read and find the
  interactive checkbox inside the
  [Server Component](../../examples/rsc/routes/articles/[slug]/index.server.tsx).

## Redux Toolkit and RTK Query

- [Weather dashboard](../../examples/rtk-query/README.md) (`rtk-query`). Switch temperature units
  and refresh a [forecast](../../examples/rtk-query/routes/forecast.tsx) to compare local and cached
  data.
- [Project activity feed](../../examples/activity-feed/README.md) (`activity-feed`). Load older
  updates from an [API route](../../examples/activity-feed/routes/activity.api.ts) with an infinite
  query. Post a new update to see how the [feed](../../examples/activity-feed/routes/activity.tsx)
  invalidates the cache.
