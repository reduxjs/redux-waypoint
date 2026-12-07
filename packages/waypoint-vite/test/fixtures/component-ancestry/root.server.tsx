import type { RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./root.server')

/** The root renders only on the server. The client routes below it read each other, never the root. */
export default function Root({ children }: RouteProps<Module>) {
  return (
    <div id="root-layout">
      <link rel="icon" href="data:," />
      {children}
    </div>
  )
}
