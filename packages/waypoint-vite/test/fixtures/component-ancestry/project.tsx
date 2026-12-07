import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './store'

import { useEffect, useState } from 'react'
import * as v from 'valibot'

import ProjectCard from './components/ProjectCard'
import ProjectPanel from './components/ProjectPanel'
import { RefreshControls } from './refresh-controls'
import { nextVisit } from './visits.server'

type Module = typeof import('./project')

export const params = v.object({ id: v.string() })

export function loader({ params }: LoaderArgs<Module>) {
  return { visit: nextVisit(params.id) }
}

export function select(_state: State, { params }: SelectArgs<Module>) {
  return { name: `Project ${params.id}` }
}

/** The page renders the card. The panel shows only once the browser opens it, so the server never renders it here. */
export default function Project({ data, loaderData, children }: RouteProps<Module>) {
  const [hydrated, setHydrated] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main data-hydrated={hydrated}>
      <h1>{data.name}</h1>
      <p id="project-visit">Visit {loaderData.visit}</p>
      <RefreshControls hydrated={hydrated} />
      <button disabled={!hydrated} onClick={() => setPanelOpen(true)}>
        Open panel
      </button>
      <ProjectCard label="Project card" />
      {panelOpen && <ProjectPanel label="Project panel" />}
      {children}
    </main>
  )
}
