import { createContextKey } from '@reduxjs/waypoint'

export type User = { id: string; name: string; projects: readonly string[] }

/** Ada can see the members of alpha and beta, but not of gamma. */
export const users: readonly User[] = [{ id: 'ada', name: 'Ada Lovelace', projects: ['alpha', 'beta'] }]

/** The tests sign in by setting this cookie to a user's ID. */
export const sessionCookie = 'user'

/** The signed-in user, or null for an anonymous request. */
export const currentUser = createContextKey<User | null>('current user')

/** The signed-in user's project service credential. Server request stores send it with RTK Query requests. */
export const serviceToken = createContextKey<string | null>('service token')

/**
 * The project service that server request stores query. Every request store gets it, including the store of a
 * component the browser loads, where no route loader runs.
 */
export const serviceOrigin = createContextKey<string>('service origin')

export function readCookie(request: Request, name: string) {
  for (const cookie of request.headers.get('Cookie')?.split(';') ?? []) {
    const [key, value] = cookie.trim().split('=')
    if (key === name) return value
  }
}
