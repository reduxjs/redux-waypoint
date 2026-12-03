import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../../store'

import { Link } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'
import * as v from 'valibot'

import { listProjects } from '../../projects.server'
import { sortByName } from '../../store'

type Module = typeof import('./layout')
type RootState = ReturnType<AppStore['getState']>

export const search = v.object({
  sort: v.optional(v.picklist(['listed', 'name']), 'listed'),
  limit: v.pipe(v.optional(v.string(), '100'), v.regex(/^\d+$/), v.toNumber(), v.minValue(1), v.maxValue(100)),
})

export function loader({ store, search }: LoaderArgs<Module, AppStore>) {
  if (search.sort === 'name') {
    store.dispatch(sortByName())
  }

  return { projects: listProjects() }
}

export function select(state: RootState, { loaderData, read, search }: SelectArgs<Module>) {
  const projects = read(loaderData.projects)
  const ordered = state.projectList.alphabetical ? [...projects].sort((a, b) => a.name.localeCompare(b.name)) : projects

  return { links: ordered.slice(0, search.limit).map(({ id, name }) => ({ id, label: name })) }
}

export default function ProjectsLayout({ data, search, children }: RouteProps<Module>) {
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
      <Link to={search.limit === 1 ? '?' : '?limit=1'}>
        {search.limit === 1 ? 'Show all projects' : 'Show one project'}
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
