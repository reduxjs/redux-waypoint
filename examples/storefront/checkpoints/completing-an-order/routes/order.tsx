import { Link, type LoaderArgs, response, type RouteProps } from '@reduxjs/waypoint'

import OrderSummary from '../components/OrderSummary'
import { ordersFor } from '../orders.server'
import { requireCustomer, signedIn } from '../session.server'

type Module = typeof import('./order')

export const middleware = [requireCustomer]

export function loader({ context, params }: LoaderArgs<Module>) {
  const customer = context.get(signedIn)
  const order = ordersFor(customer.id).find((item) => item.id === params.orderId)
  if (!order) return response({ order: null }, { status: 'not_found' })
  return { order }
}

export default function Confirmation({ data }: RouteProps<Module>) {
  const { order } = data
  return (
    <main className="page narrow">
      <title>Order | Waypoint Outfitters</title>
      {order ? (
        <>
          <h1>Order confirmed</h1>
          <p>Thanks, {order.shipping.name}. Your demo order is saved in this account.</p>
          <p className="receipt">Order {order.id}</p>
          <OrderSummary {...order} />
        </>
      ) : (
        <h1>Order not found</h1>
      )}
      <Link to="/account">All orders</Link>
    </main>
  )
}
