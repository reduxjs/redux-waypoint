---
title: '5. Working with URLs'
description: >-
  Filter and sort the product catalog with search parameters so shoppers can bookmark the results
  and share a link.
sidebar:
  order: 5
---

Try finding the least expensive tent in the catalog. With three tents, you can probably do it by
eye. But if you came back tomorrow to check prices, you'd have to do the same work again.

We want a shopper to be able to narrow down the list, sort it, and bookmark the result. We'll use
the URL to remember those choices. Along the way we'll see how a form and a link can both take us to
a new view of the same page.

Continue from `dynamic-routes` or run `node checkpoints/create.ts dynamic-routes browsing` and open
`.work/browsing`. We'll only change `routes/products.tsx`.

## Read the search parameters

Run `pnpm dev` and open `/products?category=Tents&sort=price`. The address looks promising, but
you're still looking at the whole catalog.

In Chapter 4 we used a path parameter to identify a particular product. Here the path still matches
the catalog route. The part after `?` is the query string, and Waypoint gives the loader its decoded
values in `search`. We haven't done anything with them yet.

Add `type LoaderArgs` to the Waypoint import and replace the loader. Keep the `Module` type and the
price formatter.

<!-- oxfmt-ignore -->
```tsx title="routes/products.tsx" checkpoint="working-with-urls"
export async function loader({ search }: LoaderArgs) {
  const all = await listProducts()
  const categories = [...new Set(all.map((product) => product.category))]
  const q = typeof search.q === 'string' ? search.q.trim() : ''
  const category = categories.find((name) => name === search.category) ?? ''
  const sort = search.sort === 'price' ? 'price' : 'name'

  const products = all.filter(
    (product) => (!category || product.category === category) && product.name.toLowerCase().includes(q.toLowerCase()),
  )
  products.sort((a, b) => (sort === 'price' ? a.priceCents - b.priceCents : a.name.localeCompare(b.name, 'en')))

  return { products, categories, q, category, sort }
}
```

Why check whether `search.q` is a string? Try writing down the value you'd expect for each of these
URLs.

| Query             | `search.q`         |
| ----------------- | ------------------ |
| `?q=tent`         | `'tent'`           |
| `?category=Tents` | `undefined`        |
| `?q=tent&q=pack`  | `['tent', 'pack']` |

Our search box takes one term. If the key is missing or repeated, we'll use an empty term, which
matches every name. We also check the category against the ones in the catalog. For sorting, only
the single value `'price'` overrides the default name order.

Refresh `/products?category=Tents&sort=price`. The Ridgeline Solo Tent should come first. Try
`?category=Tents&category=Backpacks&sort=unknown`. Neither choice is valid for our controls, so
you'll get all the gear in alphabetical order.

## Search with a GET form

HTML already gives us a way to turn a few choices into a query string. Give a search box a `name`
and put it in a form with `method="get"`. On submission the browser builds a query string from the
named controls and navigates to the resulting URL. We've just written a loader that knows what to do
with that URL.

Add `Form` to the import from `@reduxjs/waypoint`. Inside `Products`, before `return`, add
`const { q, category, sort } = data`. Insert these controls after the introductory paragraph and
before the empty-list check.

```tsx title="routes/products.tsx" checkpoint="working-with-urls"
<Form method="get" className="filters" key={JSON.stringify([q, category, sort])}>
  <label>
    Search gear
    <input type="search" name="q" defaultValue={q} />
  </label>
  <label>
    Category
    <select name="category" defaultValue={category}>
      <option value="">All gear</option>
      {data.categories.map((name) => (
        <option key={name}>{name}</option>
      ))}
    </select>
  </label>
  <input type="hidden" name="sort" value={sort} />
  <button>Apply</button>
  <Link to="/products">Clear filters</Link>
</Form>
<nav className="sort" aria-label="Sort products">
  Sort by
  <Link to="/products" search={{ q, category, sort: 'name' }} aria-current={sort === 'name'}>
    Name
  </Link>
  <Link to="/products" search={{ q, category, sort: 'price' }} aria-current={sort === 'price'}>
    Price
  </Link>
</nav>
```

Change the empty message to “No matching gear. Try another name or clear the filters.” Keep the list
and its detail links.

`Form` renders an HTML form. We left out `action`, so it submits to the current page. Before
hydration, or with JavaScript disabled, the browser requests a new document. After hydration,
Waypoint handles this submission like a click on a `Link`. It asks the server for the new results
and updates the page in the current document.

### Why include a hidden field?

Clear the filters. Try sorting by **Price** and then searching for `pack`. Look for `sort=price` in
the address bar. A GET submission replaces the whole query string. Without the hidden `sort` input,
the next search would drop the sort order.

The sort links solve the same problem from the other direction. We already know their destinations,
so we use `Link` with a `search` object. Each link changes `sort` and includes the applied `q` and
`category`. **Clear filters** goes straight to `/products`.

## Reopen a filtered catalog in a new tab

Clear the filters, enter `tent`, choose **Tents**, and click **Apply**. Sort by **Price**. Copy the
address into a new tab. At `/products?q=tent&category=Tents&sort=price` you should see the same
three tents in the same order.

Now change the search to `Alder` and apply it. Press Back. Did you notice that the search box went
back to `tent` as well? Try Forward to bring back `Alder`.

Typing changes the input immediately, but only submitting changes the URL. We used `defaultValue` so
the inputs start with the applied choices. When those choices change, the form's React `key` changes
too. React creates fresh controls with the new defaults, including when you move through history.
There's no second set of filters to keep in sync.

Try `lantern` while the category is still Tents. You should get the empty message. If you'd like to
compare your work, run `node checkpoints/create.ts working-with-urls check-five` and open the two
versions of `routes/products.tsx` side by side.

So far you can experiment with any of these URLs without changing anything in the shop. What happens
when the shopper actually wants that tent? In [6. Updating Data](./updating-data.md) we'll give them
a cart.
