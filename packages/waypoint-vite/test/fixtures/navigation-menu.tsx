import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

export default function Menu({ children }: RouteProps<typeof import('./navigation-menu')>) {
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main>
      <link rel="icon" href="data:," />
      <nav aria-label="Destinations" data-hydrated={hydrated}>
        <Link to="/">Home</Link>
        <Link to="/waiting?wait">Waiting root</Link>
        <Link to="/quiet/seed">Quiet layout</Link>
        <Link to="/managed?wait">Managed child</Link>
        <Link to="/server?wait">Server fallback</Link>
        <Link to="/progress/native?wait">Native child</Link>
        <Link to="/late/detached">Detached loader</Link>
        <Link to="/late/ready">Ready sibling</Link>
        <Link to="/late/hydrating">Delayed layout</Link>
        <Link to="/badge">Project badge</Link>
        <Link to="/badge/selected">Badge with a selector</Link>
        <Link to="/backlog">Update backlog</Link>
      </nav>
      {children}
    </main>
  )
}
