import type { RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

type Module = typeof import('./layout')

/** A persistent layout with state of its own. Its count survives every navigation below it. */
export default function Layout({ children }: RouteProps<Module>) {
  const [hydrated, setHydrated] = useState(false)
  const [count, setCount] = useState(0)
  const navigation = useNavigation()
  const revalidate = useRevalidate()

  useEffect(() => setHydrated(true), [])

  return (
    <main id="layout" data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <button onClick={() => setCount(count + 1)}>Layout count {count}</button>
      <button onClick={revalidate}>Refresh</button>
      <output aria-label="Navigation">{navigation.state}</output>
      <nav>
        <Link to="/">Home</Link>
        <Link to="/shell">Shell</Link>
        <Link to="/managed">Managed</Link>
        <Link to="/selected">Selected</Link>
        <Link to="/streamed/child">Streamed</Link>
        <Link to="/nested/child">Nested</Link>
        <Link to="/omitting/child">Omitting</Link>
        <Link to="/omitting/awaited">Omitting awaited</Link>
        <Link to="/abandoned">Abandoned</Link>
        <Link to="/superseded">Superseded</Link>
        <Link to="/deferred">Deferred</Link>
        <Link to="/failing">Failing</Link>
        <Link to="/revised">Revised</Link>
      </nav>
      {children}
    </main>
  )
}
