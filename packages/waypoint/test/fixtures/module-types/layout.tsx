import type { RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./layout')

export default function Layout({ children }: RouteProps<Module>) {
  return <main>{children}</main>
}
