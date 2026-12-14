---
title: '5. Working with URLs'
sidebar:
  order: 5
---

Suppose a friend wants a tent and has a tight budget. You could send the catalog link and
describe which controls to click. Let's give them a link that already shows tents, cheapest first.

## What you'll learn

- Read search parameters and decide what to do with missing, repeated, or unexpected values.
- Change one setting without losing the others, and use browser history to revisit a result.

Start with your Chapter 4 copy, or run `node checkpoints/create.ts dynamic-routes browsing`
from the project root and work in `.work/browsing`. We'll only edit `routes/products.tsx`.

## Read the address

Start Vite with `pnpm dev` and open `/products?category=Tents&sort=price`. The catalog still shows everything.
`params.productId` picked a particular product by its path. The query after `?` describes
how to view the same catalog. Waypoint puts those values in `search`.

Add `type LoaderArgs` to the Waypoint import. Replace the loader, leaving `Module` in place.

```tsx title="routes/products.tsx" checkpoint="working-with-urls"
export async function loader({ search }: LoaderArgs<Module>) {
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

A missing key gives us `undefined`. A repeated one like `?q=tent&q=pack` gives us an array.
We accept a single search string and match category names exactly against the catalog. Anything
else falls back to all names or categories. Only the single string `price` selects price order.
The default is alphabetical. Sorting the filtered array leaves the source alone.

Save and refresh that address. Look for the Ridgeline Solo Tent first, even though
it's sold out. Now try `?category=Tents&category=Backpacks&sort=unknown`. You should see all
the gear in name order.

## Build the controls

At the top of `Products`, before `return`, add `const { q, category, sort } = data`.
Insert the following between the introductory paragraph and the empty-list check.

```tsx title="routes/products.tsx" checkpoint="working-with-urls"
<form className="filters" method="get" key={JSON.stringify([q, category])}>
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
</form>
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

Change the empty message to “No matching gear. Try another name or clear the filters.”
Keep the product list and detail links.

A regular GET form puts the named fields into the URL and loads a document. The hidden field
keeps the sort order. Changing the key when the search or category changes resets the uncontrolled
inputs to the values from the URL, including on Back. Until you click **Apply**, typing only edits
the field.

The sort links use client navigation. Each `search` object describes the whole next query,
so we include the current name and category. **Clear filters** links to the bare path.

## Reopen a filtered catalog in a new tab

Search for `tent`, choose **Tents**, click **Apply**, then sort by **Price**. Copy the address
and open it in a new tab. At `/products?q=tent&category=Tents&sort=price`, you should see
the same three tents with the Ridgeline Solo Tent first.

Now sort by **Name**. The Alder Two-Person Tent moves to the top. Use Back and Forward to
switch between the two orders. Notice that the search term and category stay the same.

What happens if you change just `q` to `lantern` in the address bar? The category is still
Tents, so the list should be empty. Click **Clear filters** to see all 15 products again.

Compare `routes/products.tsx` with the
[working-with-urls copy](../../examples/storefront/checkpoints/working-with-urls/routes/products.tsx)
or create it with `node checkpoints/create.ts working-with-urls check-five`.

Continue to [6. Updating Data](./updating-data.md).
