import type { RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

/** A client layout around the Server Component pages, which can refresh the page once it hydrates. */
export default function Shell({ children }: RouteProps<typeof import('./shell')>) {
  const [hydrated, setHydrated] = useState(false)
  const revalidate = useRevalidate()
  const navigation = useNavigation()

  useEffect(() => setHydrated(true), [])

  return (
    <main data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <nav>
        <Link to="/">Projects</Link>
        <Link to="/notes">Notes</Link>
        <output aria-label="Navigation">{navigation.state}</output>
        <button disabled={!hydrated} onClick={revalidate}>
          Refresh page
        </button>
      </nav>
      {children}
    </main>
  )
}
