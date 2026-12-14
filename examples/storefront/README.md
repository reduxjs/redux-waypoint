# Waypoint Outfitters

This is the starter for [Tutorial: Storefront App](../../docs/tutorial/index.md). The only available
checkpoint is `starter`. It serves a homepage at `/` using Waypoint's default store.

## Start your shop

Use npm with Node.js 24 (24.20 or newer) or Node.js 26 and above. Open a terminal in the folder
containing this README. Create your own copy and install the packages once for all your copies.

```sh
node checkpoints/create.ts starter my-shop
npm --prefix .work install react@19 react-dom@19 @reduxjs/waypoint @reduxjs/waypoint-server
npm --prefix .work install -D vite@8 @vitejs/plugin-rsc@0.5 @reduxjs/waypoint-vite
npm --prefix .work install -D typescript @types/node@24 @types/react@19 @types/react-dom@19
cd .work/my-shop
npm run dev
```

Open the URL Vite prints. Change “Take the long way.” in `routes/home.tsx` and save to see the new
heading. To check and serve a production build, stop the development server and run these commands
from the same directory.

```sh
npm run typecheck
npm run build
npm start
```

## What to edit

Work inside `.work/my-shop/`. Keep the original files next to this README unchanged so you can always
start over. All copies use the packages in `.work/node_modules/`. Each has its own source, assets,
and build output. Git ignores `.work/`, so save a separate backup of work you want to keep.

- [`routes.ts`](./routes.ts) imports `defineRoutes` from `@reduxjs/waypoint` to map URLs to files such as
  [`routes/home.tsx`](./routes/home.tsx). The [Vite configuration](./vite.config.ts) passes the route list
  to the `waypoint` plugin from `@reduxjs/waypoint-vite`.
- [`middleware.server.ts`](./middleware.server.ts) sets the document language for screen readers.
- [`storefront.css`](./storefront.css) and `public/` supply the styling and original illustrations.
- [`catalog.server.ts`](./catalog.server.ts) holds 15 products and their reviews. Later, your loaders
  can call `listProducts()`, `findProduct(id)`, and `listReviews(id)`. Prices are in US cents. You can
  find related items by category.

## Resume, compare, or recover

From the folder containing this README, create a second copy with a new name.

```sh
node checkpoints/create.ts starter reference
git diff --no-index .work/reference/routes .work/my-shop/routes
```

You can also compare the two folders in your editor. To recover, copy back just the files you need or
continue in the fresh folder. The copy command refuses to replace an existing folder.

As chapters become available, use the previous chapter's checkpoint to begin the next one. Use the
current chapter's checkpoint to compare your result with its completed app.

See [maintaining checkpoints](./checkpoints/README.md) to add or verify a chapter.
