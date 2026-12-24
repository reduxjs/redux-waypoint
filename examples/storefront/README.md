# Waypoint Outfitters

This is the starter for **Tutorial: Storefront App**. You'll turn one homepage into an outdoor
equipment store. All 14 checkpoints share one installation.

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
  The `waypoint()` plugin in [`vite.config.ts`](./vite.config.ts) reads this file automatically.
- [`storefront.css`](./storefront.css) and `public/` supply the styles and original illustrations.
- [`catalog.server.ts`](./catalog.server.ts) holds 15 products and their reviews. Prices are in US cents.
- [`shipping.ts`](./shipping.ts) supplies the shipping field list and validation rules.
- The starter supplies [cart calculations](./cart.server.ts), [demo sessions](./session.server.ts),
  [order storage](./orders.server.ts) and a [summary component](./components/OrderSummary.tsx).
  You'll connect them to routes as you go.
- [`middleware.server.ts`](./middleware.server.ts) sets the document language for screen readers.

The copy command generates `waypoint.d.ts` for the chapter you chose, so you can check the types
right away. While `pnpm dev` is running, Waypoint keeps that file up to date. If you add routes
or managed components with the server off, run `pnpm typegen` in your copy to update it.

From your copy, check the types with `pnpm typecheck`. To try a production build, stop the development
server, run `pnpm build`, then run `pnpm start`.

## Resume, compare, or recover

From `waypoint-outfitters`, run `node checkpoints/create.ts <checkpoint> <new-folder>`. Choose the
previous chapter's checkpoint to resume or the current chapter's checkpoint to compare your work.

| Completed chapter               | Checkpoint                    | What to try                                              |
| ------------------------------- | ----------------------------- | -------------------------------------------------------- |
| 1. Getting Started              | `starter`                     | Run the homepage and make your first edit.               |
| 2. Routes and Navigation        | `routes-and-navigation`       | Share a header between the homepage and catalog.         |
| 3. Loading Data                 | `loading-data`                | Display products, prices and availability.               |
| 4. Dynamic Routes               | `dynamic-routes`              | Give each product a URL and handle missing items.        |
| 5. Working with URLs            | `working-with-urls`           | Share a filtered catalog sorted by price.                |
| 6. Updating Data                | `updating-data`               | Change a cart and refresh the count in the header.       |
| 7. Handling Errors              | `handling-errors`             | Recover from invalid quantities and failed lookups.      |
| 8. Progressive Rendering        | `progressive-rendering`       | Show the product while its reviews load.                 |
| 9. Reusable Components          | `reusable-components`         | Reuse catalog cards and load related gear independently. |
| 10. Authentication and Sessions | `authentication-and-sessions` | Sign in as a demo customer and protect account pages.    |
| 11. Forms and Validation        | `forms-and-validation`        | Correct a shipping form without losing the address.      |
| 12. Completing an Order         | `completing-an-order`         | Place an order and revisit a private receipt.            |
| 13. Adding Redux                | `adding-redux`                | Remember the last three products across pages.           |
| 14. Going to Production         | `going-to-production`         | Build and run the store with the standalone server.      |

To try the complete shop, run these commands from the project root after the initial install.

```sh
node checkpoints/create.ts going-to-production finished
cd .work/finished
pnpm dev
```

Sign in with the demo button and use fictional shipping details. **Pay with WayPal** creates a
demo order in the app. Restarting the server resets sessions, carts and orders. Signing out ends
that demo identity.

For a file comparison, run `git diff --no-index .work/finished/routes .work/my-shop/routes` from
the project root. You can also compare the folders in your editor. To recover, copy back the files you need or continue
in the fresh folder. The command refuses to replace an existing folder. Git ignores `.work/`, so keep
a separate backup of changes you want to save.
