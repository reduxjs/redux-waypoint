import type { Product } from '../catalog.server'

import { Link } from '@reduxjs/waypoint'

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function ProductCard({ product }: { product: Product }) {
  return (
    <li>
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
  )
}
