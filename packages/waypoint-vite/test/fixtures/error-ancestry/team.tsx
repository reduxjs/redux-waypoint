import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

type Module = typeof import('./team')

export function loader({ params }: LoaderArgs<Module>) {
  return { name: `Team ${params.team}` }
}

/** The links hydrate on their own, so a streaming child’s boundary receives no update from them. */
function Destinations() {
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <nav aria-label="Destinations" data-hydrated={hydrated}>
      <Link to="board">Board</Link>
      <Link to="projects/apollo/tasks">Apollo tasks</Link>
      <Link to="projects/zephyr/tasks">Zephyr tasks</Link>
    </nav>
  )
}

export default function Team({ data, children }: RouteProps<Module>) {
  return (
    <main>
      <link rel="icon" href="data:," />
      <h1 id="team">{data.name}</h1>
      <Destinations />
      {children}
    </main>
  )
}
