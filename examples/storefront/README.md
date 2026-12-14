# Waypoint Outfitters

This is the starter for **Tutorial: Storefront App**. You'll turn one homepage into an outdoor
equipment store. The illustrations, styling, and sample products are ready to use.

## Download starter project

On the Waypoint documentation site, open **Tutorial: Storefront App** and choose **Download starter
project**. Extract the ZIP, then open a terminal in the `waypoint-outfitters` folder containing this
README. The commands below use the downloaded project.

Use Node.js 24.20 or newer in the 24.x line, or Node.js 26 or later, with pnpm 12. Install once, then
create an editable copy of the first checkpoint.

```sh
pnpm install
node checkpoints/create.ts starter my-shop
cd .work/my-shop
pnpm dev
```

Open the URL Vite prints. Change “Take the long way.” in `routes/home.tsx` and save to see the new
heading. Keep the original files next to this README unchanged. Each copy has its own source, assets,
and build output. All copies share the packages installed in `waypoint-outfitters`.

## What to edit

- [`routes.ts`](./routes.ts) maps URLs to files such as [`routes/home.tsx`](./routes/home.tsx).
  [`vite.config.ts`](./vite.config.ts) passes the route list to the Waypoint plugin.
- [`storefront.css`](./storefront.css) and `public/` supply the styles and original illustrations.
- [`catalog.server.ts`](./catalog.server.ts) holds 15 products and their reviews. Prices are in US cents.
- [`middleware.server.ts`](./middleware.server.ts) sets the document language for screen readers.

From your copy, check the types with `pnpm typecheck`. To try a production build, stop the development
server, run `pnpm build`, then run `pnpm start`.

## Resume, compare, or recover

From `waypoint-outfitters`, run `node checkpoints/create.ts <checkpoint> <new-folder>`. Choose the
previous chapter's checkpoint to resume or the current chapter's checkpoint to compare your work.

| Completed chapter        | Checkpoint              | What to look for                                        |
| ------------------------ | ----------------------- | ------------------------------------------------------- |
| 1. Getting Started       | `starter`               | Homepage at `/`                                         |
| 2. Routes and Navigation | `routes-and-navigation` | Shared header and a catalog introduction at `/products` |
| 3. Loading Data          | `loading-data`          | 15 products with prices and availability                |

For example, compare the routes in your copy with the completed catalog.

```sh
node checkpoints/create.ts loading-data reference
git diff --no-index .work/reference/routes .work/my-shop/routes
```

You can also compare the folders in your editor. To recover, copy back the files you need or continue
in the fresh folder. The command refuses to replace an existing folder. Git ignores `.work/`, so keep
a separate backup of changes you want to save.
