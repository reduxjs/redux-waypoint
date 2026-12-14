import { createContextKey, redirect, type RequestMiddleware } from '@reduxjs/waypoint'
import { randomUUID } from 'node:crypto'

export type Shipping = { name: string; email: string; street: string; city: string; region: string; postal: string }

type Customer = { id: string; name: string }
type Session = { cart: Map<string, number>; customer?: Customer; shipping?: Shipping }

const sessions = new Map<string, Session>()

export const shopper = createContextKey<Session>('shopper')

export const signedIn = createContextKey<Customer>('signed in customer')

/** Start a private demo account per session. No browser-supplied identity or credentials. */
export function signIn(session: Session) {
  session.customer ??= { id: randomUUID(), name: 'Robin' }
}

export function signOut(session: Session) {
  delete session.customer
  delete session.shipping
  session.cart.clear()
}

export const openSession: RequestMiddleware = async ({ request, context }, next) => {
  const cookie = request.headers.get('Cookie')?.match(/(?:^|; *)outfitters=([^;]+)/)?.[1]
  const existing = cookie ? sessions.get(cookie) : undefined
  const session: Session = existing ?? { cart: new Map() }
  const before = session.customer
  context.set(shopper, session)

  const result = await next()
  result.headers.set('Cache-Control', 'private, no-store')

  // Retire the old cookie when the visitor signs in or out.
  if (!existing || before !== session.customer) {
    if (cookie) sessions.delete(cookie)

    const id = randomUUID()
    sessions.set(id, session)
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
    result.headers.append('Set-Cookie', 'outfitters=' + id + '; Path=/; HttpOnly; SameSite=Lax' + secure)
  }
  return result
}

export const requireCustomer: RequestMiddleware = ({ context }) => {
  const customer = context.get(shopper).customer
  if (!customer) return redirect('/sign-in')
  context.set(signedIn, customer)
}
