import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { listProjects } from '../projects.server'
import { sortByName } from '../store'

type Module = typeof import('./projects')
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

  return { links: ordered.map(({ id, name }) => ({ href: `/projects/${encodeURIComponent(id)}`, label: name })) }
}

export default function ProjectsLayout({ data, children }: RouteProps<Module>) {
  return (
    <>
      <h1>Projects</h1>
      <a href="/projects?sort=name">Sort by name</a>
      <ul>
        {data.links.map(({ href, label }) => (
          <li key={href}>
            <a href={href}>{label}</a>
          </li>
        ))}
      </ul>
      {children}
    </>
  )
}
