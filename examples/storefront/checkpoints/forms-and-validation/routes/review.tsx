import { Link, type LoaderArgs, redirect, type RouteProps } from '@reduxjs/waypoint'

import { requireCustomer, shopper } from '../session.server'

type Module = typeof import('./review')

export const middleware = [requireCustomer]

export function loader({ context }: LoaderArgs<Module>) {
  const { shipping, cart } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  if (!shipping) return redirect('/checkout')
  return { shipping }
}

export default function Review({ data }: RouteProps<Module>) {
  const address = data.shipping
  return (
    <main className="page narrow">
      <title>Review order | Waypoint Outfitters</title>
      <h1>Review order</h1>
      <h2>Ship to</h2>
      <p>
        {address.name} · {address.email}
      </p>
      <p>
        {address.street}, {address.city}, {address.region} {address.postal}
      </p>
      <Link to="/checkout">Edit shipping</Link>
    </main>
  )
}
