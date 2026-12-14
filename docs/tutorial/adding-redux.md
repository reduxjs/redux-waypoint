---
title: '13. Adding Redux'
sidebar:
  order: 13
---

We have a working shop, from browsing to order history, and we haven't written any Redux code.
Now imagine comparing three tents. After visiting each detail page, wouldn't it be nice to
find those three again at the bottom of the catalog?

## What you'll learn

- Give the application a small piece of shared browser state with Redux Toolkit.
- Record a visit in one route and combine it with fresh server data in another.

Start from `completing-an-order`, or run `node checkpoints/create.ts completing-an-order recent`
and open `.work/recent`. Stop Vite before adding the store file.

## Decide what to remember

Waypoint already creates a Redux **store**, a place to keep state and notify views when it
changes. Until now the defaults were enough. Product filters belong in a URL we can share.
Product records come from loaders. Carts and orders need the server to enforce ownership and
prices. A button's feedback can stay in local React state.

Our history is different. The product page disappears when we leave it, but the catalog still
needs the IDs we visited. We only want them for this browser document. Let's keep up to three
IDs in the store and look up their names from the current catalog.

## Make a slice

Create `store.ts` alongside `routes.ts`. The starter already includes Redux Toolkit
and React Redux. Redux Toolkit provides the tools to describe state changes. React Redux gives
components access to the store Waypoint creates.

```ts title="store.ts" checkpoint="adding-redux"
import { createSlice, type PayloadAction } from '@reduxjs/toolkit'
import { defineStore } from '@reduxjs/waypoint'

const initialState: string[] = []

const recent = createSlice({
  name: 'recent',
  initialState,
  reducers: {
    viewed(ids, action: PayloadAction<string>) {
      const id = action.payload
      return [id, ...ids.filter((previous) => previous !== id)].slice(0, 3)
    },
  },
})

export const { viewed } = recent.actions

const createStore = defineStore({ reducer: { recent: recent.reducer } })

export default createStore

export type AppStore = ReturnType<typeof createStore>

export type AppState = ReturnType<AppStore['getState']>
```

A **slice** describes one piece of state and how it changes. Calling `viewed('alder-2')` creates
an **action**, a message describing a visit. The `viewed` reducer decides the new list. It puts
that ID first, removes any older occurrence and keeps three. This Redux action updates state in
memory. The route actions we used for checkout send a request to the server.

`defineStore` returns a factory. Waypoint picks up the default export of `store.ts` automatically
and installs our reducer alongside its own. `AppStore` is the type of store that factory
creates. `AppState` is what you get when you call its `getState()` method.

## Record an actual visit

In `routes/product.tsx`, add `useEffect` to the React import. Import `useDispatch` from
`react-redux` and `viewed` from `../store`. Insert this at the start of `ProductPage`, before
the message state and the missing-product branch.

```tsx title="routes/product.tsx" checkpoint="adding-redux"
const dispatch = useDispatch()
const id = data.product?.id

useEffect(() => {
  if (id) dispatch(viewed(id))
}, [dispatch, id])
```

**Dispatch** sends the action to the store. We want to count a visit when React shows the
product in the browser. A loader can run during a refresh, and a missing product shouldn't
count. The effect uses the ID and the reducer handles repeated visits.

## Show recently viewed products in the catalog

The store has the IDs in visit order. The loader has the products that match the current
filters. We need both to show the right names. A **selector** is a synchronous function
that combines those inputs into the data our view needs.

In `routes/products.tsx`, import `type AppState` from `../store` and add `type SelectArgs` to
the Waypoint import. After the loader, add this selector.

```tsx title="routes/products.tsx" checkpoint="adding-redux"
export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  const recent = state.recent.flatMap((id) => {
    const product = loaderData.products.find((item) => item.id === id)
    return product ? [product] : []
  })
  return { ...loaderData, recent }
}
```

Waypoint calls the route's `select` function with two arguments.

- `state` is the current Redux state. Our slice supplies the IDs in `state.recent`.
- The second argument describes the matched route. We take `loaderData` from it to read
  the original record returned by the loader.

For each ID we keep the matching product, skipping anything outside the current results.
Waypoint uses the record we return as the component's `data` prop. Spreading `loaderData`
keeps the fields the page already uses. Adding `recent` gives us `data.recent`.

`RouteProps<Module>` now infers `data` from the selector's return type. Try renaming
`recent` in the returned record after adding the section below. TypeScript will flag the
old name in the view. Undo the rename before continuing.

Insert this section just before the closing `</main>`.

```tsx title="routes/products.tsx" checkpoint="adding-redux"
<section className="recent" hidden={data.recent.length === 0}>
  <h2>Recently viewed in this list</h2>
  {data.recent.map((product) => (
    <Link key={product.id} to="/products/:productId" params={{ productId: product.id }}>
      {product.name}
    </Link>
  ))}
</section>
```

Run `pnpm typecheck` and `pnpm dev`. Visit two products using links, return to Catalog and
scroll to the bottom. Visit the first one again. Does it move to the front? Refresh the catalog.
The browser creates a fresh store, so the list disappears. Submitting our GET search form also
loads a new document. The cart still belongs to the session.

## When to reach for Redux

A little shared history lets two pages cooperate without copying the catalog. For applications
that also need a client cache for server queries, Redux Toolkit includes
[RTK Query](../guides/redux.md#reuse-a-query-result). We can keep our existing loaders here.

Compare `store.ts` and the two route files with `node checkpoints/create.ts adding-redux check-thirteen`.

Continue to [14. Going to Production](./going-to-production.md).
