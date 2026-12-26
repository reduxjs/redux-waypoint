---
title: Runnable examples
description: >-
  Explore runnable Redux Waypoint apps for routing, forms, streaming, RTK Query, and more. Read the
  source or run the examples locally.
sidebar:
  label: Examples
---

Pick an example below and run its command to create a standalone app in `my-app`. Accept the prompt
to install dependencies, then run `cd my-app` and `pnpm dev`. Open the URL Vite prints.

Using npm? Put `--` before `--template` and start the app with `npm run dev`. For example, to try
the contact editor, run these commands.

```sh
npm create @reduxjs/waypoint@latest my-app -- --template forms
cd my-app
npm run dev
```

To browse the choices in your terminal, omit `--template` and choose **Start from an example**. See
[Installation](../getting-started/installation.md) for system requirements and other options.

## Routes and data

### [Todo list](../../examples/basic/README.md)

Open a todo and follow its ID through the [route configuration](../../examples/basic/routes.ts).

```sh
pnpm create @reduxjs/waypoint@latest my-app --template basic
```

### [Book catalog](../../examples/file-routing/README.md)

Filter by genre, change the sort order, and see how the
[catalog page](../../examples/file-routing/routes/books/index.tsx) reads the URL.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template file-routing
```

### [Project workspace](../../examples/ancestor-data/README.md)

Star a project and see how the [overview](../../examples/ancestor-data/routes/overview.tsx) reads
the parent route's data.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template ancestor-data
```

### [Contact editor](../../examples/forms/README.md)

Submit a blank name, then try again without JavaScript. Check which fields the
[save action](../../examples/forms/routes/contact.tsx) preserves.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template forms
```

### [Private notebook](../../examples/middleware/README.md)

Visit a private page while signed out and find the
[redirect](../../examples/middleware/routes/notebook.tsx). Sign-in uses a demo cookie.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template middleware
```

## Rendering

### [Project dashboard](../../examples/streaming/README.md)

Compare Atlas and Comet to see the [project route](../../examples/streaming/routes/project.tsx)
handle slow and failed requests.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template streaming
```

### [Product comparison](../../examples/managed-components/README.md)

Add another product and watch its
[card](../../examples/managed-components/components/ProductCard.tsx) load separately.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template managed-components
```

### [Article reader](../../examples/rsc/README.md)

Mark an article as read and find the interactive checkbox inside the
[Server Component](../../examples/rsc/routes/articles/[slug]/index.server.tsx).

```sh
pnpm create @reduxjs/waypoint@latest my-app --template rsc
```

## Redux Toolkit and RTK Query

### [Weather dashboard](../../examples/rtk-query/README.md)

Switch temperature units and refresh a [forecast](../../examples/rtk-query/routes/forecast.tsx) to
compare local and cached data.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template rtk-query
```

### [Project activity feed](../../examples/activity-feed/README.md)

Load older updates from an [API route](../../examples/activity-feed/routes/activity.api.ts) with an
infinite query. Post a new update to see how the
[feed](../../examples/activity-feed/routes/activity.tsx) invalidates the cache.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template activity-feed
```

## Storefront tutorial

Create the [Waypoint Outfitters starter](../../examples/storefront/README.md) to explore the
homepage, product catalog data, and illustrations.

```sh
pnpm create @reduxjs/waypoint@latest my-app --template storefront
```

The CLI puts the starter directly in `my-app`. To follow the
[Storefront tutorial](../tutorial/index.md),
[download the complete tutorial project](../../examples/storefront/README.md#download-starter-project).
The ZIP includes the starter and all 14 checkpoints. You can resume at any chapter or try the
complete store with the `going-to-production` checkpoint. Follow a
[cart update](../tutorial/updating-data.md), place a
[demo order](../tutorial/completing-an-order.md) and see how
[recently viewed products](../tutorial/adding-redux.md) survive client navigation.

## Run an example as a contributor

After [setting up the repository](../../CONTRIBUTING.md), run these commands from the repository
root. Replace `basic` with any example directory name to try a different app.

```sh
pnpm build
pnpm --filter ./examples/basic dev
```
