import type { RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigation } from '@reduxjs/waypoint'

export default function RootLayout({ children }: RouteProps<typeof import('./layout')>) {
  const navigation = useNavigation()

  return (
    <>
      <title>Redux Waypoint 🧭</title>
      <nav aria-label="Main">
        <Link to="/">Home</Link> · <Link to="/projects">Projects</Link>
      </nav>
      {navigation.state === 'loading' && <p role="status">Opening {navigation.destination}…</p>}
      <main>{children}</main>
    </>
  )
}
