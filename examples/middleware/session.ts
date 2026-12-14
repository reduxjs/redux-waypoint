import { createContextKey, createCookie } from '@reduxjs/waypoint'

export type User = { id: string; name: string }

/** Only a random lookup key travels in the cookie. The notebook keeps the user on the server. */
export const sessionCookie = createCookie('demo-session', { maxAge: 60 * 60 * 24 * 7 })

/** The application middleware sets this on every request: the user found in the notebook, or null for a visitor. */
export const currentUser = createContextKey<User | null>('current user')

/** The notebook's middleware sets this once it knows someone is signed in, so its loaders never see null. */
export const signedInUser = createContextKey<User>('signed-in user')
