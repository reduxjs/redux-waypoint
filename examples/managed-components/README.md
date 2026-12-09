# Product comparison

A page that compares kitchen appliances side by side. Each product card is a **managed component**: a reusable
component with its own loader that any page can render. It shows:

- A **component loader** in `components/ProductCard.tsx` that looks a product up through an **RTK Query** endpoint,
  and a `select` function that reads the result from the RTK Query cache.
- **Typed caller props**: pages render `<ProductCard productId="kettle" />`, and the loader and selector receive
  `props.productId`.
- **Browser-initiated loading**: the server renders the products named in the URL. Adding another one is local React
  state, so the browser asks the server to load that card on its own. The card's `props` schema allows this.
- **Independent pending and error states**: a card that is loading shows its own `Pending` view while the others stay
  on screen, and an unknown product fails into its own `Error` view.

Open http://127.0.0.1:3000/?products=blender,teapot-9000 to start with a different comparison, including a product
that doesn't exist.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-managed-components... build
pnpm --filter waypoint-example-managed-components start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run
`pnpm --filter waypoint-example-managed-components dev`.

## Read these first

1. `components/ProductCard.tsx` has the card's `props` schema, `loader`, `select`, `Pending` and `Error`.
2. `routes/compare.tsx` keeps the compared products in React state and renders a card for each.
3. `products-api.ts` defines the RTK Query endpoints over the sample catalog in `catalog.server.ts`.
4. `store.ts` adds the API to the Redux store, so Waypoint can deliver its cache entries.
