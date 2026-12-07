import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { listProjects } from '../projects.server'

/** Listing the projects is quick, so this page has nothing to stream. */
export function loader() {
  return { projects: listProjects() }
}

export default function Projects({ data }: RouteProps<typeof import('./projects')>) {
  return (
    <ul>
      {data.projects.map((project) => (
        <li key={project.id}>
          <Link to="/projects/:id" params={{ id: project.id }}>
            {project.name}
          </Link>{' '}
          ({project.archived ? 'archived' : `owned by ${project.owner}`})
        </li>
      ))}
    </ul>
  )
}
