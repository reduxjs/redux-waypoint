import { action, Form, Link, type LoaderArgs, redirect, type RouteProps } from '@reduxjs/waypoint'

import { ordersFor } from '../orders.server'
import { requireCustomer, shopper, signedIn, signOut } from '../session.server'

type Module = typeof import('./account')

export const middleware = [requireCustomer]

export function loader({ context }: LoaderArgs<Module>) {
  const customer = context.get(signedIn)
  const orders = ordersFor(customer.id).map(({ id, subtotal }) => ({ id, subtotal }))
  return { name: customer.name, orders }
}

export const actions = {
  leave: action({
    handler(_input: undefined, { context }) {
      signOut(context.get(shopper))
      return redirect('/')
    },
  }),
}

export default function Account({ data, actions }: RouteProps<Module>) {
  return (
    <main className="page narrow">
      <title>Account | Waypoint Outfitters</title>
      <h1>Welcome, {data.name}</h1>
      <p>Demo account for this session only.</p>
      <h2>Your orders</h2>
      {data.orders.length === 0 && <p>No orders yet.</p>}
      {data.orders.map((order) => (
        <p key={order.id}>
          <Link to="/orders/:orderId" params={{ orderId: order.id }}>
            Order {order.id.slice(0, 8)} · USD {(order.subtotal / 100).toFixed(2)}
          </Link>
        </p>
      ))}
      <div className="actions">
        <Link to="/cart">View cart</Link>
        <Form action={actions.leave}>
          <button>Sign out</button>
        </Form>
      </div>
    </main>
  )
}
