import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

type Module = typeof import('./layout')

export default function Layout({ children }: RouteProps<Module>) {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])

  return (
    <>
      <link rel="icon" href="data:," />
      <nav>
        <Link to="/books/:id" params={{ id: 'alpha' }}>
          Alpha
        </Link>{' '}
        <Link to="/books/:id" params={{ id: 'beta' }}>
          Beta
        </Link>{' '}
        <Link to="/cards">Cards</Link>
      </nav>
      <main data-hydrated={hydrated}>{children}</main>
    </>
  )
}
