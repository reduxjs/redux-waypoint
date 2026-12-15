import { redirect, type RequestMiddleware, type RouteProps } from '@reduxjs/waypoint'

import { shopper, signedIn } from '../session.server'

type Module = typeof import('./customer')

const requireCustomer: RequestMiddleware = ({ context }) => {
  const customer = context.get(shopper).customer
  if (!customer) return redirect('/sign-in')

  context.set(signedIn, customer)
}

export const middleware = [requireCustomer]

export default function CustomerLayout({ children }: RouteProps<Module>) {
  return children
}
