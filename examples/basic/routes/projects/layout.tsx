import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../../store'

import { Link } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

import { listProjects } from '../../projects.server'
import { sortByName } from '../../store'

type Module = typeof import('./layout')
type RootState = ReturnType<AppStore['getState']>

export function loader({ store, request }: LoaderArgs<Module, AppStore>) {
  if (new URL(request.url).searchParams.get('sort') === 'name') {
    store.dispatch(sortByName())
  }

  return { projects: listProjects() }
}

export function select(state: RootState, { loaderData, read }: SelectArgs<Module>) {
  const projects = read(loaderData.projects)
  const ordered = state.projectList.alphabetical ? [...projects].sort((a, b) => a.name.localeCompare(b.name)) : projects

  return { links: ordered.map(({ id, name }) => ({ id, label: name })) }
}

export default function ProjectsLayout({ data, children }: RouteProps<Module>) {
  const [reversed, setReversed] = useState(false)
  const [interactive, setInteractive] = useState(false)
  useEffect(() => setInteractive(true), [])
  const links = reversed ? [...data.links].reverse() : data.links

  return (
    <>
      <h1>Projects</h1>
      <Link to="./" search={{ sort: 'name' }}>
        Sort by name
      </Link>
      <button disabled={!interactive} aria-pressed={reversed} onClick={() => setReversed(!reversed)}>
        Reverse order
      </button>
      <ul>
        {links.map(({ id, label }) => (
          <li key={id}>
            <Link to="/projects/:projectId" params={{ projectId: id }}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
      {children}
    </>
  )
}
