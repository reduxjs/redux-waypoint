import { action, Form, Link, type LoaderArgs, redirect, type RouteProps } from '@reduxjs/waypoint'

import { requireCustomer, shopper, signedIn, signOut } from '../session.server'

type Module = typeof import('./account')

export const middleware = [requireCustomer]

export function loader({ context }: LoaderArgs<Module>) {
  const customer = context.get(signedIn)
  return { name: customer.name }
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
      <p>No orders yet.</p>
      <div className="actions">
        <Link to="/cart">View cart</Link>
        <Form action={actions.leave}>
          <button>Sign out</button>
        </Form>
      </div>
    </main>
  )
}
