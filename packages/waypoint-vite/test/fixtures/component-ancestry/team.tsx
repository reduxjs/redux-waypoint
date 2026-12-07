import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { useEffect, useState } from 'react'
import * as v from 'valibot'

import TeamCard from './components/TeamCard'
import { RefreshControls } from './refresh-controls'
import { nextVisit } from './visits.server'

type Module = typeof import('./team')

export const params = v.object({ team: v.string() })

export function loader({ params }: LoaderArgs<Module>) {
  return { visit: nextVisit(`team/${params.team}`) }
}

/** Every route from the team down renders in the browser. */
export default function Team({ params, loaderData, children }: RouteProps<Module>) {
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <h1>Team {params.team}</h1>
      <p id="team-visit">Visit {loaderData.visit}</p>
      <RefreshControls hydrated={hydrated} />
      <TeamCard label="Team card" />
      {children}
    </main>
  )
}
