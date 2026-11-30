import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useSelector } from 'react-redux'

import { listProjects } from '../projects'
import { sortByName } from '../store'

export function loader({ store, request }: LoaderArgs<typeof import('./projects'), AppStore>) {
  if (new URL(request.url).searchParams.get('sort') === 'name') {
    store.dispatch(sortByName())
  }

  return { projects: listProjects() }
}

export default function ProjectsLayout({ data, children }: RouteProps<typeof import('./projects')>) {
  const alphabetical = useSelector((state: ReturnType<AppStore['getState']>) => state.projectList.alphabetical)
  const projects = alphabetical ? [...data.projects].sort((a, b) => a.name.localeCompare(b.name)) : data.projects

  return (
    <>
      <h1>Projects</h1>
      <a href="/projects?sort=name">Sort by name</a>
      <ul>
        {projects.map((project) => (
          <li key={project.id}>
            <a href={`/projects/${encodeURIComponent(project.id)}`}>{project.name}</a>
          </li>
        ))}
      </ul>
      {children}
    </>
  )
}
