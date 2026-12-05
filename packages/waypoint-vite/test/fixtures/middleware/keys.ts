import { createContextKey } from '@reduxjs/waypoint'

export type Viewer = { name: string }

/** The signed-in viewer, or null for an anonymous request. */
export const viewer = createContextKey<Viewer | null>('viewer')

/** The viewer's credential for the project service. Middleware and loaders send it; it never reaches the browser. */
export const serviceToken = createContextKey<string>('service token')
