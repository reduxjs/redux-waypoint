---
title: '13. Adding Redux'
description: >-
  Track recently viewed products with a Redux Toolkit slice and display them in the catalog using
  the store Waypoint already provides.
sidebar:
  order: 13
---

We've built a working shop with Redux Waypoint without writing any Redux code. Waypoint creates a
Redux **store** for us and uses it to keep track of what to show as we navigate. If we're happy with
our shop as it stands, we can keep that default setup.

There is one more feature I'd like to add, though. Say you're comparing tents. You follow a
recommendation to a lantern, check the price of a mug and head back to the catalog. Which tent were
you looking at? It'd be handy to have a short list of recently viewed products right there.

We'll give the product page a way to record a visit and let the catalog read that history. In the
process we'll see how Redux Toolkit fits into Waypoint and how a route can combine application state
with the data it loads.

Start from `completing-an-order`, or run `node checkpoints/create.ts completing-an-order recent` and
open `.work/recent`. Stop Vite before adding the store file.

## Decide what to remember

Where would you keep that list in a React app? We could use `useState` in the product page, but as
soon as we navigate to the catalog, that page goes away. We could lift the state up to the shared
layout and arrange for both pages to have access to it. We already have another place to keep state
that outlives an individual page, though. That's the Redux store.

Let's decide how much information to put there. We could save the whole product each time we visit a
page. What happens if the price changes by the time we get back to the catalog? Which price should
we show?

We'll keep just the last three IDs, most recent first. When we display a link we'll get the product
from the same loader result as the rest of the catalog. That also gives us a convenient way to
respect the current filters.

## Describe a visit with Redux Toolkit

The starter includes Redux Toolkit and React Redux. With Redux Toolkit we can describe one piece of
our state, called a **slice**, and how it changes. We'll use React Redux to talk to the store from a
component.

Create `store.ts` alongside `routes.ts`.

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

Let's walk through what happens when someone looks at the Alder tent.

1. Calling `viewed('alder-2')` creates a Redux **action**, a small object describing what happened.
   Redux Toolkit generates `viewed` for us from the entry in `reducers`. The ID we passed in becomes
   `action.payload`.
2. We send that action to the store. Redux calls a **reducer** with the current state and the action
   to work out the next state. The `viewed` function inside `reducers` handles our visit. If the
   tent was already in the list, we move it to the front without leaving a second copy behind.
3. The store keeps the new list at `state.recent` and lets interested views know that the state has
   changed.

We've used the word “action” before. A Waypoint route action like `actions.add` asks the server to
change a cart. A Redux action like `viewed('alder-2')` tells the store about something that
happened. Recording a visit here happens entirely in the browser.

How did we choose `state.recent`? Look at the key we passed to `defineStore`. Waypoint finds the
default export of `store.ts` and calls it to create a store with our reducer alongside its own. We
can infer `AppStore` from that function, then `AppState` from the store's `getState` method. That'll
come in handy when we read the list.

## Record an actual visit

The product loader might run several times while we're on one page. Think about what happens when we
add something to the cart. Revalidation runs the loader again, but we haven't visited a new product.
What we care about is which product React actually showed in the browser.

In `routes/product.tsx`, add `useEffect` to the React import. Import `useDispatch` from
`react-redux` and `viewed` from `../store`. Put these lines at the start of `ProductPage`, above
`useAction` and the missing-product check.

```tsx title="routes/product.tsx" checkpoint="adding-redux"
const dispatch = useDispatch()
const id = data.product?.id

useEffect(() => {
  if (id) dispatch(viewed(id))
}, [dispatch, id])
```

Sending a Redux action to the store is called **dispatching** it. We get the `dispatch` function
from `useDispatch`. The effect records a visit when the page appears or the ID changes, and skips a
missing product.

## Show recently viewed products in the catalog

There are two lists to work with now. One contains IDs in the order we visited them. The other
contains products in the order the shopper chose, perhaps by price. How do we show the recent links
in visit order and still leave the grid sorted by price?

We can calculate that list whenever we have the current state and the loader result. A function that
reads state and derives a value from it is called a **selector**. Waypoint lets a route export a
selector called `select`.

In `routes/products.tsx`, import `type AppState` from `../store` and add `type SelectArgs` to the
Waypoint import. Insert this function after the loader.

```tsx title="routes/products.tsx" checkpoint="adding-redux"
export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  const recent = state.recent.flatMap((id) => {
    const product = loaderData.products.find((item) => item.id === id)
    return product ? [product] : []
  })
  return { ...loaderData, recent }
}
```

Waypoint passes two arguments to `select`. The first is the current Redux state, including our
`recent` slice. The second gives us information about this route. We're taking `loaderData` from it,
the original record returned by the catalog loader. `SelectArgs<Module>` lets TypeScript infer which
products we're working with.

For each recent ID, we keep the matching product if it's in the current results. A lantern drops out
when we filter to tents, even though the ID is still in the store.

Up to now we've used `data` in our route components to read what the loader returned. **When we
export `select`, its return value becomes the component's `data` prop.** We spread `loaderData` to
keep the fields the catalog already uses and add the list of products as `recent`.

Insert this section just before the closing `</main>` in `Products`.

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

Hover over `data.recent` in your editor. It's a list of products, even though `state.recent` is a
list of strings. `RouteProps<Module>` gets the type from the selector's return value. Try dropping
`...loaderData` from that return value and see which parts of the page TypeScript flags. Put it back
before running the app.

## How long does the history last?

Run `pnpm typecheck` and `pnpm dev`. Use the catalog links to visit the Alder Two-Person Tent, add
it to your cart and follow its recommendation to the Firefly Camp Lantern. Click **Catalog** and
scroll to the bottom. You should see the lantern first, then the tent.

Search for `tent` and click **Apply**. Only the tent should appear in the recent list. Click **Clear
filters**. The lantern is back! After hydration, both our GET form and our links navigate in the
same document. The loader returned a different set of products and the selector ran again with the
same history.

Apply the search once more, then refresh the browser. Take a moment to look at what survived.

- The search is still there because it's in the URL.
- The products came from a fresh loader result. Our cart is still on the server, and the browser
  sent the session cookie.
- The recent links disappeared. Loading a new document created a new store, and we started with an
  empty list of IDs.

This is a useful way to decide where a new piece of state belongs. Who needs it, and how long should
it last? A component can often keep a temporary interaction to itself. For history shared by two
routes during a visit, a small slice works well. If you need to cache server queries across views,
Redux Toolkit also includes [RTK Query](../guides/rtk-query.md). Our catalog loader already has the
products we need here.

Compare the store and the two route modules with
`node checkpoints/create.ts adding-redux check-thirteen`. We've finished the features we set out to
build. In [14. Going to Production](./going-to-production.md), we'll turn off the development server
and run the whole shop from a production build.
