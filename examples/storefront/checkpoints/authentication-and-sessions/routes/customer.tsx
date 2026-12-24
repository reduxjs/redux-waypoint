import { redirect } from '@reduxjs/waypoint'

import { shopper, signedIn } from '../session.server'

const requireCustomer: Route.Middleware = ({ context }) => {
  const customer = context.get(shopper).customer
  if (!customer) return redirect('/sign-in')

  context.set(signedIn, customer)
}

export const middleware = [requireCustomer]

export default function CustomerLayout({ children }: Route.Props) {
  return children
}
