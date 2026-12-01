import type { RouteProps } from '@reduxjs/waypoint'

export function Pending() {
  return <p>Server layout pending</p>
}

export default function Layout({ children }: RouteProps<typeof import('./pending-layout.server')>) {
  return <section>{children}</section>
}
