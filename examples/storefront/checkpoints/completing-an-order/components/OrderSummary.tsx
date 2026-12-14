import type { readCart } from '../cart.server'

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function OrderSummary({ items, subtotal }: Awaited<ReturnType<typeof readCart>>) {
  return (
    <section>
      <h2>Order summary</h2>
      {items.map(({ product, quantity, lineCents }) => (
        <div className="line" key={product.id}>
          <img src={product.image} width="72" height="60" alt="" />
          <span>
            {quantity} × {product.name}
          </span>
          <strong>{price.format(lineCents / 100)}</strong>
        </div>
      ))}
      <p className="price">Total {price.format(subtotal / 100)}</p>
    </section>
  )
}
