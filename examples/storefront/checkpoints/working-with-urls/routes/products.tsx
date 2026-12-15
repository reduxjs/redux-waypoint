import { Form, Link, type LoaderArgs, type RouteProps } from '@reduxjs/waypoint'

import { listProducts } from '../catalog.server'

type Module = typeof import('./products')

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

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Products({ data }: RouteProps<Module>) {
  const { q, category, sort } = data
  return (
    <main className="catalog">
      <title>Gear catalog | Waypoint Outfitters</title>
      <h1>Gear catalog</h1>
      <p>From a daypack for the trail to a tent for the whole family.</p>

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

      {data.products.length === 0 ? (
        <p>No matching gear. Try another name or clear the filters.</p>
      ) : (
        <ul className="products">
          {data.products.map((product) => (
            <li key={product.id}>
              <img src={product.image} width="240" height="200" alt="" />
              <p>{product.category}</p>
              <h2>
                <Link to="/products/:productId" params={{ productId: product.id }}>
                  {product.name}
                </Link>
              </h2>
              <div className="product-details">
                <strong>{price.format(product.priceCents / 100)}</strong>
                {product.inventory > 0 ? 'In stock' : <span className="sold-out">Out of stock</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
