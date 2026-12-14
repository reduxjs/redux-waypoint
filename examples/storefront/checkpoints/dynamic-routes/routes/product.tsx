import { Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'

import { findProduct } from '../catalog.server'

type Module = typeof import('./product')

export async function loader({ params }: LoaderArgs<Module>) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return { product }
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function ProductPage({ data }: RouteProps<Module>) {
  const { product } = data
  if (!product) {
    return (
      <main className="page">
        <title>Product not found</title>
        <h1>Product not found</h1>
        <Link to="/products">Back to catalog</Link>
      </main>
    )
  }

  return (
    <main className="page">
      <title>{product.name}</title>
      <Link to="/products">Back to catalog</Link>
      <article className="detail">
        <img src={product.image} alt="" width="240" height="200" />
        <div>
          <p>{product.category}</p>
          <h1>{product.name}</h1>
          <p className="price">{price.format(product.priceCents / 100)}</p>
          <p>{product.description}</p>
          <p>{product.inventory > 0 ? 'In stock' : 'Out of stock'}</p>
        </div>
      </article>
    </main>
  )
}
