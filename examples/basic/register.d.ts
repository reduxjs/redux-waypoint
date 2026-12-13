import type { routes } from './routes'

/** Share the optional route registration across the application and Node projects. */
declare module '@reduxjs/waypoint' {
  interface Register {
    routes: typeof routes
  }
}
