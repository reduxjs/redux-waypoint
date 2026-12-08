import { createContextKey } from '@reduxjs/waypoint'

export type User = { id: string; name: string }

/**
 * DEMO ONLY, NOT AUTHENTICATION. The sign-in page stores the user's ID in this cookie as plain text, with no password,
 * signature or expiry, so anyone can edit it to become another user. A real application stores a signed session or
 * token and verifies it on every request.
 */
export const sessionCookie = 'demo-session'

/** The Set-Cookie value that keeps `userId` signed in for a week. HttpOnly keeps the cookie from the page's scripts. */
export function signedInCookie(userId: string) {
  return `${sessionCookie}=${userId}; Max-Age=604800; HttpOnly; SameSite=Lax; Path=/`
}

/** The application middleware sets this on every request: the user the cookie names, or null for a visitor. */
export const currentUser = createContextKey<User | null>('current user')

/** The notebook's middleware sets this once it knows someone is signed in, so its loaders never see null. */
export const signedInUser = createContextKey<User>('signed-in user')
