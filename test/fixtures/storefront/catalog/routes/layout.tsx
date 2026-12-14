import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

export default function Layout({ children }: RouteProps<typeof import('./layout')>) {
  return (
    <>
      <nav>
        <Link to="/">Waypoint Outfitters</Link>
        <Link to="/catalog">Catalog</Link>
      </nav>
      {children}
    </>
  )
}
