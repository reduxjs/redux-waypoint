import { createContextKey } from '@reduxjs/waypoint'

export type User = { id: string; name: string; projects: readonly string[] }

/** The sign-in page offers these people. Each one can see the members of their own projects. */
export const demoUsers: readonly User[] = [
  { id: 'ada', name: 'Ada Lovelace', projects: ['alpha', 'beta'] },
  { id: 'grace', name: 'Grace Hopper', projects: ['gamma'] },
]

/**
 * The sign-in page stores the demo user's ID in this cookie. It names the user directly, with no password, signature or
 * expiry, so anyone can set it. A real application stores a signed session or token and verifies it on each request.
 */
export const sessionCookie = 'demo-user'

/** The signed-in user, or null for an anonymous request. */
export const currentUser = createContextKey<User | null>('current user')

/** The signed-in user and the project that the members route authorized them to see. */
export const projectMember = createContextKey<{ user: User; projectId: string }>('project member')

/** The signed-in user's project service credential. Server request stores send it with RTK Query requests. */
export const serviceToken = createContextKey<string | null>('service token')

/**
 * The project service that server request stores query, or an empty string for sample data. Every request store gets
 * it, including the store of a component the browser loads, where no route loader configures the service.
 */
export const serviceOrigin = createContextKey<string>('service origin')
