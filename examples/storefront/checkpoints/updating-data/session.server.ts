import { createContextKey, type RequestMiddleware } from '@reduxjs/waypoint'
import { randomUUID } from 'node:crypto'

type Session = { cart: Map<string, number> }

const sessions = new Map<string, Session>()
export const shopper = createContextKey<Session>('shopper')

/** An unknown cookie always gets a fresh ID. The browser never supplies the cart. */
export const openSession: RequestMiddleware = async ({ request, context }, next) => {
  const cookie = request.headers.get('Cookie')?.match(/(?:^|; *)outfitters=([^;]+)/)?.[1]
  const existing = cookie ? sessions.get(cookie) : undefined
  const session = existing ?? { cart: new Map<string, number>() }
  context.set(shopper, session)

  const result = await next()
  result.headers.set('Cache-Control', 'private, no-store')
  if (!existing) {
    const id = randomUUID()
    sessions.set(id, session)
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
    result.headers.append('Set-Cookie', 'outfitters=' + id + '; Path=/; HttpOnly; SameSite=Lax' + secure)
  }
  return result
}
