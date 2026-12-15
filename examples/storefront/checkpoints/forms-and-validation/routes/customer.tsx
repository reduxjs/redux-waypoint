import { redirect, type RequestMiddleware, type RouteProps } from '@reduxjs/waypoint'

import { shopper, signedIn } from '../session.server'

type Module = typeof import('./customer')

const requireCustomer: RequestMiddleware = ({ context, request }) => {
  const customer = context.get(shopper).customer
  if (!customer) {
    if (new URL(request.url).pathname === '/checkout') {
      return redirect('/sign-in', { search: { next: 'checkout' } })
    }
    return redirect('/sign-in')
  }

  context.set(signedIn, customer)
}

export const middleware = [requireCustomer]

export default function CustomerLayout({ children }: RouteProps<Module>) {
  return children
}
