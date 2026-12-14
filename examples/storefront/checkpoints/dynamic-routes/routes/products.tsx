import { Link, type RouteProps } from '@reduxjs/waypoint'

import { listProducts } from '../catalog.server'

type Module = typeof import('./products')

export async function loader() {
  const products = await listProducts()
  return { products }
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function Products({ data }: RouteProps<Module>) {
  return (
    <main className="catalog">
      <title>Gear catalog | Waypoint Outfitters</title>
      <h1>Gear catalog</h1>
      <p>From a daypack for the trail to a tent for the whole family.</p>

      {data.products.length === 0 ? (
        <p>We have no gear to show right now. Please check back soon.</p>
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
