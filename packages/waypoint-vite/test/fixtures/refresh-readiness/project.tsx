import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './store'

import { useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'
import * as v from 'valibot'

import ProjectBadge from './components/ProjectBadge'
import { nextVisit } from './visits.server'

type Module = typeof import('./project')

export const params = v.object({ id: v.string() })

export function loader({ params }: LoaderArgs<Module, AppStore>) {
  return { visit: nextVisit(params.id) }
}

export function select(state: State, _args: SelectArgs<Module>) {
  return { filesOpen: state.filesOpen }
}

/** The project shows a badge the browser could load on its own. Its files show only once the browser opens them. */
export default function Project({ data, loaderData, params, children }: RouteProps<Module>) {
  const revalidate = useRevalidate()
  const navigation = useNavigation()
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main>
      <link rel="icon" href="data:," />
      <h1>Project {params.id}</h1>
      <p id="project-visit">Visit {loaderData.visit}</p>
      <output aria-label="Navigation">{navigation.state}</output>
      <button disabled={!hydrated} onClick={revalidate}>
        Refresh project
      </button>
      <ProjectBadge label="Project badge" />
      {data.filesOpen && children}
    </main>
  )
}
