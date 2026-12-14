import type { Cookie, CookieOptions, RequestMiddleware } from '@reduxjs/waypoint'

import { createCookie, redirect } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

test('reads from either Fetch input and writes to mutable response headers', () => {
  const options: CookieOptions = {
    path: '/',
    domain: 'example.com',
    maxAge: 60,
    expires: new Date(),
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
  }

  const preferences = createCookie('preferences', options)
  expectTypeOf(preferences).toEqualTypeOf<Cookie>()

  const remember: RequestMiddleware = async ({ request }, next) => {
    expectTypeOf(preferences.get(request)).toEqualTypeOf<string | undefined>()
    expectTypeOf(preferences.get(request.headers)).toEqualTypeOf<string | undefined>()

    const page = await next()
    expectTypeOf(preferences.set(page.headers, 'compact', { sameSite: 'strict' })).toBeVoid()
    expectTypeOf(preferences.clear(page.headers, { path: '/notes', sameSite: 'none', secure: true })).toBeVoid()
  }

  expectTypeOf(remember).toBeFunction()
  preferences.clear(redirect('/').headers)
})

test('only strings and applicable attributes are accepted', () => {
  const cookie = createCookie('preferences')
  const headers = new Headers()

  // @ts-expect-error Pass the request or its headers, not a raw header.
  cookie.get('preferences=compact')
  // @ts-expect-error Write to headers.
  cookie.set(new Response(), 'compact')
  // @ts-expect-error Structured values require explicit serialization.
  cookie.set(headers, { compact: true })
  // @ts-expect-error The name is fixed at declaration.
  cookie.set(headers, 'compact', { name: 'theme' })
  // @ts-expect-error Expiration is a Date.
  cookie.set(headers, 'compact', { expires: 'tomorrow' })
  // @ts-expect-error Only the three SameSite policies are supported.
  createCookie('preferences', { sameSite: true })
  // @ts-expect-error Clearing always sets the lifetime.
  cookie.clear(headers, { maxAge: 60 })
  // @ts-expect-error Clearing always sets the expiration date.
  cookie.clear(headers, { expires: new Date() })
})
